/* ============================================================
   足球人生 · 核心仿真引擎
   ------------------------------------------------------------
   负责：游戏状态、属性成长、天数制训练、状态(form)、比赛关键点、
   体能、联赛评级(星级)、赛季推进、身价、转会、成就、存档槽。
   本文件不直接操作 DOM。
   ============================================================ */
'use strict';

/* ---------- 随机工具（种子 RNG · mulberry32） ----------
   全部随机数走同一条可复现的流：G.seed 是开档种子（只读展示），
   G.rngState 是流状态，随存档保存/恢复 —— 同一份存档读档后
   继续游戏，结果与不读档完全一致（P2：可复现、可回归测试）。
   G 不存在（开档前的预览等）时退回 Math.random，不影响向导。 */
function rnd(){
  if(typeof G==='undefined'||!G) return Math.random();
  if(typeof G.rngState!=='number') G.rngState=(G.seed>>>0)||1;
  let t=(G.rngState=(G.rngState+0x6D2B79F5)>>>0);
  t=Math.imul(t^(t>>>15),t|1);
  t^=t+Math.imul(t^(t>>>7),t|61);
  return ((t^(t>>>14))>>>0)/4294967296;
}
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
   容量点数由耐力决定，满场消耗由联赛级别决定，恢复按容量百分比。
   体能影响两处（1205.4 修正过时注释）：比赛发挥（fatigueMul，开场
   <60% 成功率打折）与训练收益（trainFitMul，周均训练日开场 <60%
   经验打折）。「还能踢多久」由换人门槛决定。 */
function fitCap(stamina){
  const s=(typeof stamina==='number')?stamina:(G?G.attr.stamina:10);
  return Math.max(20,Math.round(FIT_CAP_PER_STAMINA*s));
}
function fitMax(G_){ return fitCap((G_||G).attr.stamina); }
function fitPctOf(G_, v){
  const g=G_||G, max=fitMax(g);
  return clamp(Math.round((typeof v==='number'?v:g.fitness)/max*100),0,100);
}
/* 满场 90 分钟的消耗点数：联赛基准 × 位置/角色系数（1203）。
   WB/B2B 显著高于 CB —— 位置差异进入体能模型。 */
function posFitMul(g){
  const gg=g||G;
  const p=POS_FIT_COST[gg.position]!=null?POS_FIT_COST[gg.position]:1;
  const r=ROLE_FIT_COST[gg.fieldRoleId];
  return r!=null?r:p;
}
function matchCostPt(tier, g){
  const gg=g||G;
  const t=tier||(gg?gg.clubTier:3);
  const base=FIT_MATCH_COST_PT[t]||FIT_MATCH_COST_PT[3];
  return Math.round(base*posFitMul(gg));
}
/* 疲劳系数：开场体能 ≥60% 无惩罚；60%→20% 线性降到 0.88。
   用开场百分比（fitBefore）而非实时值：惩罚的是「带着疲惫上场」，
   不是「踢到下半场自然消耗」——后者已经由换人机制处理。 */
function fatigueMul(fitPct){
  if(fitPct>=FIT_FRESH_PCT) return 1;
  const t=clamp((fitPct-FIT_TIRED_PCT)/(FIT_FRESH_PCT-FIT_TIRED_PCT),0,1);
  return FIT_FATIGUE_MIN+(1-FIT_FATIGUE_MIN)*t;
}

/* 低体能训练折扣（1205.4 M2）：周均训练日开场体能 → 经验供给系数。
   ------------------------------------------------------------
   病因：doTraining 的经验供给不含任何体能项 —— 零体能苦练与满血
   训练拿到一模一样的经验（探针实测 ratio=1.000），「养生 vs 苦练」
   的权衡不存在。fatigueMul 只作用于比赛成功率，训练端是漏洞。

   取「训练日开场体能（ledger.from）的均值」而不是单点：
   · 单点（如第一天开场）会漏掉「周一满血、周五疲惫」的周中衰减；
   · 周末值（after）会把恢复日的回血算进训练收益，方向反了。
   周均才是「这一周训练时腿平均有多沉」的真实度量。

   锚与 fatigueMul 同源（FIT_FRESH_PCT=60）：周均 ≥60% 恒 1 ——
   健康路径（每周回满 / 正常轮换）逐比特不变，这是 stop 信号。
   60%→0% 线性降到 FIT_TRAIN_XP_MIN=0.65：练了总比不练强，
   疲惫训练仍保留 65% 收益，是「打折」不是「禁止」。

   零 RNG、纯读 ledger：体能账本（weekFitWalk 逐日公式）/重分配/
   衰退概率/溢出率全部不动。折扣只乘进经验供给 base。 */
function trainFitMul(w,gg){
  if(!w||!Array.isArray(w.ledger)||!w.ledger.length) return 1;
  const g=gg||G;
  const max=(w.max>0)?w.max:fitMax(g);
  if(!(max>0)) return 1;
  const trainDays=w.ledger.filter(d=>d.kind==='train');
  if(!trainDays.length) return 1;
  const mean=trainDays.reduce((a,d)=>a+d.from,0)/trainDays.length;
  const pct=mean/max*100;
  if(pct>=FIT_TRAIN_FRESH_PCT) return 1;
  const t=clamp(pct/FIT_TRAIN_FRESH_PCT,0,1);
  return FIT_TRAIN_XP_MIN+(1-FIT_TRAIN_XP_MIN)*t;
}

/* ---------- 五阶段成长曲线（1203 重做） ----------
   17~22 高速成长 / 23~26 缓速增长 / 27~30 巅峰平台（只重分配）/
   31~33 开始衰退 / 34~38 快速衰退。
   旧曲线 29 岁才衰退、24 岁就进重分配期，巅峰期来得太早也走得太快。
   新曲线把「不增长只挪点」的平台期放在 27~30 —— 现实中球员的巅峰：
   能力不再涨，但可以通过训练把点数从用不上的属性挪到吃饭属性上。
   训练系数（作用于 doTraining 的经验供给）： */
function ageFactor(age){
  if(age<=18) return 1.30;
  if(age<=20) return 1.15;
  if(age<=22) return 0.95;
  if(age<=24) return 0.60;
  if(age<=26) return 0.35;
  if(age<=30) return 0;      /* 巅峰平台：训练不产生净成长，只能重分配 */
  if(age<=31) return -0.12;
  if(age<=33) return -0.20;
  if(age<=35) return -0.35;
  return -0.55;
}
/* 比赛成长系数（1203：比赛成长也吃年龄曲线）。
   旧实现比赛成长完全不吃年龄 —— 34 岁还在靠比赛涨点，不符合事实。
   17~26 全额（年轻时比赛是第二引擎）；27~30 平台期比赛只「维持」
   （1205.6 M3：维持系数 MATCH_PLATEAU_KEEP=0.15，旧值 0 等于没有维持）；
   31+ 递减（老将通过高水平比赛延缓衰退，但不再净增长）。 */
function matchAgeFactor(age){
  /* 1204.8 青年期比赛成长打折（用户：「延长发展的时间」）
     ------------------------------------------------------------
     旧实现 ≤26 岁恒为 1 —— 17 岁少年和 26 岁巅峰球员从比赛里
     学到的东西一样多，于是天才 8 个赛季就从全国联赛冲到英冠顶级。
     现实里年轻球员的比赛收益是渐进的：身体还没长开、决断不稳、
     教练给的战术权重低，同样 90 分钟学到的东西远少于成年球员。
     实测（6 seed，天才出身，每周练 3 天）：
       旧：17岁 CA134 → 26岁 CA225（8 季摸到英冠，另两出身同龄已被甩开）
       新：17岁 CA118 → 26岁 CA206（10 季才到英甲，三出身 26 岁 converges）
     24 岁起接近全额（0.90），26 岁全额 —— 巅峰期与衰退期完全不动。
     训练成长（ageFactor）不改：训练是玩家主动投入，该有回报；
     这里只压「白拿」的比赛成长，让发展节奏由玩家的经营决定。 */
  if(age<=18) return 0.45;
  if(age<=20) return 0.60;
  if(age<=22) return 0.78;
  if(age<=24) return 0.90;
  if(age<=26) return 1;
  /* 1205.6 M3：平台期比赛维持系数（旧值 0 —— 「比赛白踢」的真空段）。
     0.15 的定标依据与排除 0.20 的理由见 data.js MATCH_PLATEAU_KEEP 注释。
     训练曲线 ageFactor 在同段仍为 0（只能重分配），两者职责不同：
     比赛维持 = 出场本身仍有小幅收益；训练重分配 = 主动投入改形状不改总量。 */
  if(age<=30) return MATCH_PLATEAU_KEEP;
  if(age<=33) return 0.35;
  return 0.15;
}
/* 是否处于「重分配期」：27~30 平台期，训练只能挪点不能造点 */
function isRespecAge(age){ return age>=27 && age<=30; }

/* 学习倍率：随「所在联赛水平 vs 自身能力」的差距缩放（FM 式可提升空间）。
   3★（联赛平均）= 1.0 基准；能力越低学得越多（能学的多），能力越高学得越少。 */
function learnMul(G_){
  const st=caStars(calcCA(G_),G_.clubTier);
  return clamp(1+(3-st)*0.18,0.4,1.8);
}

/* ============================================================
   联赛评级（CA 虚量 300 体系）
   · CA = Σ(attr/20 × 位置权重) × 300，全 20 属性才 300（永远到不了）
   · 联赛 CA 均值见 LEAGUE_QUALITY（英超 205 / 英冠 180 / 英甲 155 / 英乙 132 / 全国联赛 112）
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
function caStars(v,tier){ return starsFromPct(caPercentile(v,tier)); }
/* 1203.23 全位置巅峰定标：星级门控 t=((stars-3)/2)^4。
   用户定标（5★ 世界级）：前锋 35+10 / 边锋与拖后 20+15 / 前腰 10+20。
   放宽只给「远高于联赛」的巅峰画像：5★ t=1 吃满，4.5★ t=0.316，
   3.5★ t=0.004 几乎不动 —— 低星观感（无 S、均分 6.1~7.0）完整保留。
   指数取 4 而非 3：4.5★ poacher 在 gateP=3 时 0.576 球/场，
   顶穿 rating-balance/mid-balance 的 ≤0.55 护栏；gateP=4 压到 0.548。
   所有巅峰放宽参数（big 供给/转化率/助攻/份额/射门权重）统一走这个门控，
   避免「无条件放宽」把低星一起带飞（实验 E1 的教训：3.5★ 冒 S、极差超标）。 */
function starGate(g){
  const gg=g||G;
  const t=clamp((caStars(calcCA(gg),gg.clubTier)-3)/2,0,1);
  return t*t*t*t;
}
/* 1204.6 产量膨胀平衡：「碾压本级联赛」段（CA 超出本级的定标锚点）边际递减。
   ------------------------------------------------------------
   用户实测：全 19 属性（CA285）在英超争冠队单季 74 球 42 助 ——
   英超单季进球纪录 34~36，这是两倍纪录，数值膨胀。
   根因：三层放宽（bigChance/conversionProb/eventSuccessProb）都按
   「属性超联赛均值的差值」线性计价且三层相乘 —— 全19 比定标锚点
   （CA242）每项只高 ~1.4 点，产量却从 42 飙到 76。
   ------------------------------------------------------------
   踩过的坑①：dimOver 挂在「属性−联赛均值」差值上（knee 4.3/2.0）。
   定标锚点差值 4.26 贴着拐点，但星级精确的 5★ 角色画像（CA240，
   权重集中在 finishing）差值 5.0+ **越过拐点**，被一起削 ——
   poacher 36.3→33.3、winger 球助比率压翻（role-rework 两条 FAIL）。
   抬拐点（5.5）则全19 差值 5.66 也几乎不触顶，压不住膨胀。
   「属性差值」不是区分定标与极端画像的正确坐标。
   踩过的坑②：收 PERS_SHARE_STAR（0.85→0.68/0.62）。persScale 只乘
   进球不乘助攻，单向削进球同样压翻比率。份额封顶保持 0.85。
   ------------------------------------------------------------
   正确坐标是 **CA 超出本级定标锚点的程度**：锚点 =
   leagueCAMean(tier)×STAR_BASE_RATIO + 1.5×PLAYER_SPREAD_CA
   （英超 ≈242，即「远超本级联赛」的定标画像）。CA 在锚点 +10 以内
   （定标 CA242 / 5★ 角色画像 CA240）gate=1 完全不受影响；
   超出部分只按 20% 计价 —— 全19 CA285 超出 43 点，gate≈0.40，
   争冠队 76 球 → ~39 球（纪录档上沿），极端工况（满补强+倾斜）
   ~38 球。tail 初版取 0.2 而非更狠的 0.1：0.1 时全19 进球（29）反而
   低于定标画像（43），「属性全满却不如偏科天才」违背成长观感；
   0.2 让全19 与定标同档（39 vs 43，班底/画像差异内），仍碾压
   4.5★（~17 球），星级单调性保持。
   【1205.13 U1 更正】上面这段是 1204.6 的原始定标记录。**当前值已是
   0.15**（1204.8 收紧，见 DIM_OVER_TAIL 常量处的扫描记录），不是 0.2。
   旧注释留着「tail 取 0.2」会让读代码的人以为常量是 0.2 —— 与 M6
   同源病（注释与常量不同源）。这里保留历史推演但明确标注现值。
   锚点随级别走：低级别「碾压本级」同样递减（英甲全19 也 67 球，
   同样两倍于本级金靴观感），但低级别定标画像（CA183）不受影响。
   现实锚点：从「远超联赛」到「碾压联赛」的边际收益递减 ——
   射术 17→19 的提升远小于 13→15（防守强度、机会质量都有天花板）。
   gate 只乘 persGoalExpect 的 raw（persXG 分子），不乘 persRaw 分母
   → persScale=gate，进球结算回落；助攻不受影响，极端画像进球仍
   远高于助攻，比率保持。纯确定性计算，不消耗 RNG（预览零随机原则）。 */
const DIM_KNEE_CA=10;         /* 锚点之上留 10 点余量（锚点+10 内不衰减） */
const DIM_OVER_TAIL=0.15;     /* 超出余量的部分只按 15% 计价（1204.8：0.2→0.15）
   ------------------------------------------------------------
   1204.8 收紧原因：低级别产量闸门落地后，天才升超更早，满属性
   （CA295）在英超霸榜更久 —— 64 seed 大样本出现一条 10 连冠长尾
   （旧引擎同样本最长 7）。整体夺冠率虽从 47% 降到 44%，但长尾反而
   变长，说明「碾压联赛」段的边际收益 still 太高。
   扫描 0.20/0.15/0.12 × knee 10/6 定标取 0.15：
     · 连冠 10 → 8，夺冠率 43%，升级季夺冠 18/256（全部回到护栏内）；
     · 英超 5★ 定标 35.6 球**分毫不动**（over≈0，不触尾）；
     · 全19 极端画像 43 球 → 36 球（英超纪录 34~36 的上沿，更真实）。
   0.12 反而让夺冠率回升到 47%（极端画像被压过头，竞争格局变乱），
   且全19 只剩 31 球 —— 「属性全满却不如偏科天才」的观感问题重现。 */
function dimOverCA(ca,tier){
  const anchor=leagueCAMean(tier)*STAR_BASE_RATIO+1.5*PLAYER_SPREAD_CA;
  const over=ca-anchor;
  return over<=DIM_KNEE_CA?1:(DIM_KNEE_CA+(over-DIM_KNEE_CA)*DIM_OVER_TAIL)/over;
}
/* 1204.8 低级别产量闸门（用户反馈：「现在在英甲/乙的数据太超模了」）
   ------------------------------------------------------------
   实测病因（8 seed，5★ 27 岁定标画像，各级别本队争冠档）：
     英超 36.1 球 / 英冠 49.0 / 英甲 39.4 / 英乙 41.0 / 全国 44.4
   —— 低级别进球比英超还高，完全反了。现实里英甲金靴约 20~25 球，
   英乙/全国联赛更少（机会质量、队友供给、比赛节奏都差一截）。
   ------------------------------------------------------------
   为什么 dimOverCA 拦不住：它按「CA 超出本级锚点」计价，而 5★ 画像
   本来就贴着锚点（over≈0），gate 恒为 1。18 岁英甲天才 CA174 甚至
   **低于**锚点 193.8 —— 递减根本不触发。
   为什么压青年 ageFactor 也无效：低级别一季 +15 CA 主要来自比赛成长，
   训练因子只占小头（扫描 1.30→1.00 产量几乎不动）。
   ------------------------------------------------------------
   真正的根因是**量纲**：三层放宽（big 供给 / 成功率 / 转化率）都按
   「属性 − 本级联赛均值」的差值线性计价。弱联赛均值低 → 同样的绝对
   属性差值更大 → 三层全部顶满，于是「英甲的梅西」比「英超的梅西」
   进得还多。这不是球员问题，是联赛机会质量没有被计价。
   所以补一道**按级别的机会质量闸门**：级别越低，同样的统治力能兑换的
   实际进球越少。定标（12 seed，5★ 27 岁，本队争冠档）：
     英超 36.5 → 英冠 28.4 → 英甲 25.8 → 英乙 17.4 → 全国 16.8
   梯度单调、量级贴近现实金靴（英超纪录 34~36 / 英冠 25~30 / 英甲 20~25），
   且英超恒为 1（巅峰定标 35+10 分毫不动，边锋 20+18.5 / 前腰 11.9+21.8 全保）。
   英冠与英甲同取 0.58：英冠联赛均值更高、属性差值更小，同一个乘数
   自然产出略高的进球（28.4 vs 25.8），不需要额外拉开系数。
   3.5★ 低星画像同步回落（英超 11.9 球不变，英甲 5.5 球），星级单调性保持。
   只乘 persGoalExpect 的 raw（分子），不乘 persRaw 分母 —— 否则
   persScale 恒等抵消（1204.7 踩过的通道陷阱）。助攻不受影响。 */
const TIER_OUTPUT_MUL={1:1, 2:0.58, 3:0.58, 4:0.46, 5:0.38};
/* 1204.8 年轻球员产出折扣（用户：「前期成长曲线压低一点」）
   ------------------------------------------------------------
   现实里 17~19 岁的天才哪怕能力值已经很高，也不会立刻打出成年顶级
   产量：对抗、决断稳定性、教练信任度、出场时间都需要时间。
   实测 18 岁英甲天才 17.6 球（已接近英超金靴）→ 加折扣后 11.5 球。
   24 岁起恒为 1，巅峰期完全不受影响。与级别闸门相乘（两条独立通道：
   一条管「联赛机会质量」，一条管「年轻球员还没适应」）。 */
function youthOutputMul(age){
  if(age<=17) return 0.70;
  if(age<=19) return 0.80;
  if(age<=21) return 0.90;
  if(age<=23) return 0.97;
  return 1;
}
/* 1205.3 方案 A（N4 评级量纲归一）：评级贡献分分母的「产量口径乘数」。
   ------------------------------------------------------------
   病因：GRADE_TARGET 按英超量纲定标，而产量自 1204.8 起被
   TIER_OUTPUT_MUL × youthOutputMul 压到 0.266~0.58 —— 评级端不归一，
   低级别/年轻球员的贡献分被系统性压扁，三个下游（兴趣 rep / 话语权
   form / 薪资保底 grade）同时失真：三身份首季话语权 21/22/30 全 <40，
   生涯经营层第一季集体锁死（见分析报告 N4/I2）。
   修法：分母乘回同一口径的乘数。gradeMul 由 advanceSeason 按
   **出场加权**归档（recordMatch 逐场累积 gradeMulAcc）——赛季内
   年龄跨档/冬窗转会跨级时，取的是每场实际生效乘数的均值，
   比「季末单点取值」更准。零 RNG，stable 比赛流逐比特不变。
   老存档/手工 summary 无 gradeMul → 恒 1，旧口径逐比特不变。 */
function gradeMulOf(s){
  const v=s&&s.gradeMul;
  return (typeof v==='number'&&isFinite(v)&&v>0)?v:1;
}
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
/* ============================================================
   球队档位与角色体系
   每级别 20 队按 CA 在本联赛的排名分 4 档：
   争冠集团(4) / 中上游(5) / 保级无忧(7) / 力争保级(4)
   角色三档（教练沟通确定，1202.6：边缘球员已移除）→ 决定出场计划：
   · 核心球员：队内核心，几乎每场首发
   · 常规先发：稳定 11 人之一
   · 有用一员：替补深度，固定时间登场
   ============================================================ */
/* 档位定义：name = 档位名；basePos = 该档在 20 队里的预期排名（球迷预期用）
   具体分档由 CA 在本联赛的排名决定：前 4 / 5~8 / 9~15 / 16~19 */
const TEAM_BANDS=[
  {id:'title',   name:'争冠集团', basePos:2,  spread:1.5},
  {id:'upper',   name:'中上游',   basePos:6,  spread:2},
  {id:'safe',    name:'保级无忧', basePos:12, spread:2},
  {id:'releg',   name:'力争保级', basePos:18, spread:2.5}
];
/* 档位不再写死：直读运行时联赛的集团归属（league.js leagueBandOf，
   含赛季末洗牌与玩家存在感加成）。旧的 TIER_BAND_MAP 双层 Proxy 已删除。 */
function bandOf(tier, idx){ return leagueBandOf(tier, idx); }
/* ============================================================
   定位（三档，纯表现驱动，1202.7）
   ------------------------------------------------------------
   周期教练谈判已移除：定位不再靠「申请」，完全由场上表现决定：
   · 连续 3 场评分达标 → 升一档（升先发 ≥6.5 / 升核心 ≥7.0，1204.8c）
   · 连续 5 场评分 <6.0 → 降一档
   · 每次变动后 3 轮冷却，防止反复横跳
   · 变动时生成「主教练谈话」事件（G.roleTalk），UI 弹出并记入生涯日志
   起始定位（1204.8b 分化）：天才=有用一员 / 弃子=常规先发 / 中流砥柱=核心；
   转会=报价承诺的定位；
   留队/续约/跨赛季=保留现有定位（你没换队，地位不重置）。
   首季同样参与自动升降（低级别刷出高分本来就该有奖励）。
   ============================================================ */
const ROLE_UP_STREAK=3;                       /* 升级：连续 3 场达标 */
/* 1204.8c 升级门槛按目标档位分化（用户定案）：
   升常规先发 6.5 / 升核心 7.0。旧版统一 7.0 —— 有用一员场均只踢
   30 多分钟，评分天然吃亏，均分 6.8 的 5★ 球员整季凑不出三连 7.0，
   卡死在「替补→低分→升不了→继续替补」的死循环。
   主力位置看稳定贡献（6.5），核心位置才看统治级表现（7.0）。 */
const ROLE_UP_MIN={starter:6.5, key:7.0};
/* 1205.10 I4：低级别（t4/t5）升先发门槛 6.5 → 6.3（owner 裁决）。
   取证（tools/_probe-i4-120510.js，6 seed × 18 季真实模拟）：
   天才首季均分 6.17~6.41，未升档的 3 个 seed 最长连续 ≥6.5 只有 2 场
   —— 差一场，首季升先发仅 3/6。候选扫描：
     门槛      首季升先发  首季进球  首季场均分钟  天才峰值  首季升核心
     6.5(旧)     3/6       1.8       43.4       236.2      0/6
     6.3         6/6       3.0       54.6       234.5      0/6   ← 选定
     6.2         6/6       3.7        —         233.2      越 S3
     6.0         6/6       2.3        —         233.7      越 S3
     连续2场     6/6       3.3        —         237.0      越 S3
    6.3 是唯一不越「首季不得升核心」护栏的候选（S3：替补起步是设计语义）。
    体验账（按升档事件切段，每 seed 首季均值；探针初版按赛后 role 字段
    聚合得到的「均分钟 36.5→59.9」口径有误 —— role 是赛后定位，会把
    整季都算进先发段。正确读数是**场次翻倍**，场均分钟基本不变，
    因为出场模型是 held_constant，本轮没动）：
      升档前段  场次 27.5 → 15.7   均分钟 33.2 → 32.4   总进球 0.83 → 0.50
      升档后段  场次 10.5 → 22.3   均分钟 70.4 → 70.1   总进球 1.00 → 2.50
    即：少踢 11.8 场替补、多踢 11.8 场先发，净首季进球 1.8 → 3.0。
   连锁代价（owner 明确接受）：天才峰值 236.2 → 234.5（随机流下游效应，
   不升反降），与中流峰值 CA 差 3.0 → 1.3；进球差 10.5 → 10.0、
   生涯长度差 / 首英超差不变 —— CA 压缩归因是天才峰值微降，非中流变强。
   作用域：只动 t4/t5 的「升 starter」；t1~t3 与「升 key」仍 6.5/7.0。
   中流（t2 开档）/ 弃子（t3 开档）生涯逐比特不变（升级只会 t 减小，
   永远不进 t4/t5）。RNG 调用结构不变（只改阈值）。
   回滚：本常量回 6.5 即完全复原。 */
const ROLE_UP_MIN_LOW=6.3;                    /* t4/t5 升先发（I4） */
const ROLE_DOWN_STREAK=5, ROLE_DOWN_MAX=6.0;  /* 降级：连续 5 场 <6.0 */
const ROLE_CHANGE_COOLDOWN=3;                 /* 变动后 3 轮内不再变动 */

/* 能力口径的起始定位：只用于开档与旧档非法值兜底，
   不再参与周期推荐（谈判层已移除）。≥4.2★ 核心 / ≥3.5★ 先发 / 否则有用一员。 */
function coachRecommend(G_){
  const g=G_||G;
  const st=caStars(calcCA(g),g.clubTier);
  const band=bandOf(g.clubTier,g.clubIdx);
  const s=st-(BAND_ROLE_REQ[band]||0);
  if(s>=4.2) return 'key';
  if(s>=3.5) return 'starter';
  return 'squad';
}
/* 定位重算：保留现有定位（留队/跨赛季不重置地位），非法值才按能力兜底 */
function refreshRole(G_){
  const g=G_||G;
  if(ROLE_ORDER.indexOf(g.roleId)<0) g.roleId=coachRecommend(g);
  return g.roleId;
}
/* 纯表现驱动的自动升降：每场结算后调用（applyWeekResult 内）。
   返回 null 或 {from,to,dir}；变动写入 G.roleTalk 待 UI 弹出，
   同时记入 eventsLog（生涯面板可回看）。升降不对称 + 冷却防震荡。 */
function checkRoleChange(g){
  if(!g || g.retired) return null;
  const log=Array.isArray(g.lowStreakLog)?g.lowStreakLog:[];
  if((g.roleChangeCd||0)>0) return null;
  const i=ROLE_ORDER.indexOf(g.roleId);
  if(i<0) return null;
  let to=null, dir=null;
  /* 1204.8c：门槛按目标档位取（升先发 6.5 / 升核心 7.0）
     1205.10 I4：低级别联赛（t4/t5）升先发改用 ROLE_UP_MIN_LOW=6.3。
     只作用于「目标档位 = starter」这一条边，升核心仍是 7.0（首季不得升核心，S3）。*/
  const upMin=(g.clubTier>=4&&ROLE_ORDER[i+1]==='starter')
    ?ROLE_UP_MIN_LOW:(ROLE_UP_MIN[ROLE_ORDER[i+1]]||7.0);
  if(i<ROLE_ORDER.length-1 && log.length>=ROLE_UP_STREAK
     && log.slice(-ROLE_UP_STREAK).every(r=>r>=upMin)){
    to=ROLE_ORDER[i+1]; dir='up';
  }else if(i>0 && log.length>=ROLE_DOWN_STREAK
     && log.slice(-ROLE_DOWN_STREAK).every(r=>r<ROLE_DOWN_MAX)){
    to=ROLE_ORDER[i-1]; dir='down';
  }
  if(!to) return null;
  const from=g.roleId;
  g.rolePrev=from; g.roleId=to;
  g.roleChangeCd=ROLE_CHANGE_COOLDOWN;
  g.lowStreakLog=[];
  g.roleTalk={from,to,dir,round:viewRound,season:g.season};
  pushEvent(g,{type:'coach',season:g.season,round:viewRound,
    text:dir==='up'
      ?`连着几场硬仗你都站了出来，教练把你升为${ROLE_PLAN[to].name}。`
      :`这段时间你始终没找到节奏，教练把你调整为${ROLE_PLAN[to].name}。`});
  return g.roleTalk;
}
/* 取走待弹出的谈话事件（取出即清，避免重复弹） */
function takeRoleTalk(g){
  const gg=g||G;
  const t=gg&&gg.roleTalk;
  if(gg) gg.roleTalk=null;
  return t||null;
}
/* 出场计划：只由定位决定，确定性执行 */
function appearancePlan(G_){
  const g=G_||G;
  const roleId=g.roleId||coachRecommend(g);
  const plan=ROLE_PLAN[roleId]||ROLE_PLAN.squad;
  /* 常规先发的计划换人：65~80 分钟随机（每场掷一次）。
     旧版固定 75' 且被「体能<65% 才执行」前置条件架空，实测平均 89.9 分钟。
     现在到点必换（体能更差时仍可能提前被 fitCheck 换下）。 */
  const subAt=plan.subAt?ri(65,80):0;
  return {
    role:plan.name, roleId,
    st:caStars(calcCA(g),g.clubTier),
    start:plan.start,
    from:plan.from,                       // 替补登场分钟（首发为 0）
    subAt,                                // 计划下场分钟（0=打满）
    subByFit:plan.subByFit,               // 体能跌破（%）换下，0=不因体能换
    subByRating:plan.subByRating,         // 连续 N 个关键点评分<6 换下，0=不因评分换
    expectMinutes: plan.subAt?'65~80' : (plan.start?90:(plan.from?90-plan.from:0))
  };
}

/* ---------- 新游戏（CA 虚量 300 体系） ----------
   CA = Σ(attr/20 × 位置权重) × 300（全 20 属性 → 300，实际天花板由 PA 决定）
   · 联赛均值见 LEAGUE_QUALITY（五级英格兰联赛）
   · 出身初始 CA 见 ORIGIN_CA（按联赛星级分位换算）：
     中流砥柱 英冠 3.5★ → 181~186 / 豪门弃子 英甲 3.5★ → 156~161 / 天才 全国联赛 2★ → 92~96
   · 属性 = CA 预算按权重分配：attr[k] = 20×CA份额/权重，允许短板 2~9
   · 特点领域属性保底 10~13（特点可辨，身份描述的一部分） */
/* 起始 CA = 联赛均值 + z × 标准差（z 由目标星级换算）。
   1204.8b 起始定位分化（与 CA 匹配）：
   中流砥柱 英冠中游·核心球员 / 豪门弃子 英甲·常规先发 / 天才 全国联赛·有用一员。 */
const ORIGIN_CA={
  hometown:{ca:[181,186], tier:2},   /* Championship 3.5★（均值 180） */
  youth:   {ca:[156,161], tier:3},   /* League One 3.5★（均值 155） */
  /* 1204.8 天才起始 CA 下调（用户方案：「降低天才球员的起始属性，
     延长发展的时间，自然就平衡了，不然天才现在对比另外两个开局的优势太大」）
     ------------------------------------------------------------
     旧值 114~118 是全国联赛 4★（均值 112）—— 另两个出身都是 3.5★，
     天才一开档就比同龄人高一档，加上 17 岁起步 + 潜力 291，
     实测 24 岁就 CA210（豪门弃子同龄 218 但已 24 岁、中流砥柱 216 且到顶）。
     新值 92~96 ≈ 全国联赛 2★：少年天才「天赋出众但还没长开」，
     起点低于联赛平均，需要靠训练与比赛一点点挣上来。
     注意：**只降起点不够** —— 比赛成长占主导，起点低反而每季涨更多，
     26 岁仍收敛到 CA220（实测）。必须同时压青年期比赛成长速率
     （见 matchAgeFactor），发展期才真的被拉长。 */
  genius:  {ca:[92,96], tier:5}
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

/* ============================================================
   1204.7 叙事风格（NARRATIVE）
   ------------------------------------------------------------
   玩家在创建流程里选一种「这段生涯要怎么被讲述」：
     · stable 稳定发挥 —— 当前优化后的全部逻辑。没有换教练、没有伤病，
       成绩基本由实力与决策决定。适合想安心刷生涯的人。
     · drama  戏剧性   —— 你自己会受伤（队医报告 + 伤缺观战）、对手班底
       起伏、半程多开一个冬季转会窗。真实球员的生涯就是这样。
     · brutal 残酷挑战 —— 在 drama 之上再加压：转会门槛更高、强弱压制
       更狠、个人发挥更不稳定、下课线更严、伤病预算更大。
   ------------------------------------------------------------
   实装进度（每版只承诺**已经落地**的玩法，绝不让玩家选了个空壳）：
     · P1 1204.7：字段 + 创建 UI，三档都在表里，只有 stable enabled。
     · P2 1205.0：drama 解锁 —— 班底漂移、球员伤病（1205.0c 重做）、冬季转会窗。
       教练更迭（coachSystem）留给 P3，所以 drama 的 desc **不提教练**，
       coachSystem 在 P2 期间置 false（参数保留，P3 直接翻 true 即可）。
     · P3 1205.1：教练实体 + 管理层谈话 + 队长袖标 + brutal 解锁（本版已落地）。
       五个压力参数全部接到真实计算点：
         transferGateAdd → approachClub 兴趣值扣减（下家更挑剔）
         tierGapMul      → leagueStrength 集团系数围绕 1 放大（强弱更悬殊）
         formVarMul      → playerFormRoll 方差倍率（超神/哑火都更极端）
         sackLineShift   → advanceCoachSeason 下课线收紧
         injuryBudgetMul → 每季伤病预算（1205.0c 已接）
   ------------------------------------------------------------
   随机纪律铁律：stable 档必须与 1204.6 的引擎 RNG 序列**逐比特一致**。
   所有 drama/brutal 的新随机消耗都必须挂在 narrative!=='stable' 的分支里，
   否则全部平衡回归（104+48+27+27+30 条）会一起漂移。 */
const NARRATIVE={
  stable:{
    id:'stable', name:'稳定发挥', tag:'推荐', enabled:true,
    desc:'成绩由实力与决策决定。没有换教练、没有突发伤病，你可以安心规划每一个窗口。',
    lead:'适合第一次玩，或者想把一段生涯完整刷到退役。',
    /* 以下参数是 P2/P3 的挂钩点，stable 全部取「不改变现有行为」的值 */
    coachSystem:false,      /* 教练任期 / 管理层谈话 / 下课 */
    injuryEvents:false,     /* 球员伤病随机事件（1205.0c：伤的是你本人） */
    squadDrift:false,       /* AI 队班底均值回归 + 随机游走 */
    transferGateAdd:0,      /* 转会兴趣门槛额外加分（brutal +15~20） */
    tierGapMul:1,           /* GROUP_TIERS 强弱差距倍率（brutal 拉大） */
    formVarMul:1,           /* 个人发挥方差倍率（brutal ×1.5） */
    sackLineShift:0,        /* 下课线偏移档数（brutal 差 1 档） */
    injuryBudgetMul:1,      /* 伤病预算倍率 */
    matchIncidents:false,   /* 1205.17 C3 比赛意外（红牌/乌龙/绝杀叙事），stable 整段跳过 */
    euroCup:false           /* 1205.19 C1 欧洲冠军杯，stable 整段跳过（零 RNG、零周历占用） */
  },
  drama:{
    id:'drama', name:'戏剧性', tag:'真实起伏', enabled:true,
    desc:'你会受伤，教练会换人，成绩崩了管理层要约谈你；对手班底起伏，半程多开一个冬窗。熬够年资还能戴上队长袖标。真实足坛的生涯就是这样。',
    lead:'适合已经熟悉系统、想要真实足坛起伏的玩家。伤期照常训练，康复后重新上场。',
    /* 1205.1 P3：教练实体已落地，coachSystem 正式打开 */
    coachSystem:true, injuryEvents:true, squadDrift:true,
    transferGateAdd:0, tierGapMul:1, formVarMul:1, sackLineShift:0, injuryBudgetMul:1,
    matchIncidents:true,
    euroCup:true
  },
  brutal:{
    id:'brutal', name:'残酷挑战', tag:'高压', enabled:true,
    desc:'在戏剧性之上再加压：下家更挑剔、强弱更悬殊、你的发挥更不稳定、教练下课更快、伤病更频繁。',
    lead:'适合把这段生涯当成挑战来打的人。每一个窗口、每一次续约都得自己挣。',
    coachSystem:true, injuryEvents:true, squadDrift:true,
    transferGateAdd:18, tierGapMul:1.05, formVarMul:1.5, sackLineShift:1, injuryBudgetMul:1.4,
    matchIncidents:true,
    euroCup:true
  }
};
const NARRATIVE_ORDER=['stable','drama','brutal'];
const NARRATIVE_DEFAULT='stable';
/* 读当前档的叙事配置（读档兜底：老档无 narrative → stable）。
   所有 P2/P3 的新逻辑都从这里取参数，不直接读 G.narrative 字符串。 */
function narrativeCfg(g){
  const gg=g||G;
  const id=(gg&&gg.narrative)||NARRATIVE_DEFAULT;
  return NARRATIVE[id]||NARRATIVE.stable;
}

/* ============================================================
   1205.17 C3 · 比赛意外日程（drama/brutal 专属）
   ------------------------------------------------------------
   三类意外，每场封顶 1 条（先红牌后乌龙，绝杀是独立叙事判定）：
     red     红牌：某方一人被罚下。红牌分钟之后该方的背景进球
             期望 ×0.85 —— 用「确定性筛除」实现（每个候选球掷一次
             rnd()<0.15 则删），不重掷泊松、不改既有进球的分钟与文案，
             RNG 消耗次数 = 该方红牌后的候选进球数（可为 0）。
     ownGoal 乌龙：把该分钟既有的一粒背景进球改判为乌龙 ——
             **比分不变**（球本来就进了），只换文案、不算任何人的
             个人进球/评分产出。零额外 RNG（复用既有进球的分钟）。
     lateWin 绝杀叙事：不改比分（90' 比分已定），只在终场哨前插一条
             叙事拍，挂「最后一球发生在 80' 之后且决定胜负」的既有事实。
   ------------------------------------------------------------
   随机流铁律：stable 档整段跳过（matchIncidents:false），一次 rnd()
   都不消耗；drama/brutal 的新消耗全部挂在下面这个 if 里。
   消耗量恒定：matchIncidents 开启时恒 3 次 rnd()（红牌我方判定 1 +
   红牌对方判定 1 + 乌龙判定 1），与是否中招无关 —— 三版预生成
   （normal/tempo/cautious）的消耗次数一致，随机流不会因分支长短漂移。
   红牌筛除的额外消耗 = 该方红牌后的候选进球数（可为 0），
   这是「意外真的改变比赛」的最小代价，只发生在 drama/brutal。
   续场（h1Seed）：意外日程由种子带入（h1Incidents），下半场不重掷 ——
   保证三版预生成的意外完全一致，半场切战术不会让红牌/乌龙消失。
   频率量级（施工前探针实测）：红牌 ~0.05×2×0.5 + 乌龙 ~0.04 ≈ 每场
   0.09 条 → 46 场/季 ≈ 4.1 条/季；红牌净影响 ≈ 0.17 球/季，
   不触碰 voice/interest 平衡护栏，无需复算 GRADE_TARGET。 */
function rollMatchIncidents(G_,h1Seed){
  /* 续场：直接复用种子（不掷骰）。种子缺失（老档/异常）→ 无意外。 */
  if(h1Seed) return (h1Seed.h1Incidents&&typeof h1Seed.h1Incidents==='object')
    ?h1Seed.h1Incidents:{red:null,ownGoal:null};
  if(!narrativeCfg(G_).matchIncidents) return {red:null,ownGoal:null};
  /* 恒 3 次 rnd()：三次判定先全部掷完，再按优先级取一条（每场封顶 1）。
     不能写成 else-if 短路 —— 那样消耗次数随结果变化，续场三版的
     随机流就会因「哪版中了红牌」而分叉。 */
  const r0=rnd(), r1=rnd(), r2=rnd();
  let red=null, ownGoal=null;
  if(r0<0.05) red={side:0,minute:18+Math.floor(r1*65)};        /* 18~82' */
  else if(r1<0.05) red={side:1,minute:18+Math.floor(r0*65)};
  else if(r2<0.04) ownGoal={side:r0<0.5?0:1};   /* side=犯错方（球进自家门） */
  return {red,ownGoal};
}

/* ============================================================
   1205.0 P2a · 班底漂移（引擎侧状态机）
   ------------------------------------------------------------
   量纲与护栏见 leagues.js 的 SQUAD_DRIFT_* 注释。这里只管三件事：
     ① 每季推进一次（advanceSeason 内、联赛重建之前）；
     ② 状态持久化在 G.squadShift（长度 20 的整数数组，随存档走）；
     ③ stable 档**整段跳过**，一次 rnd() 都不消耗。

   为什么不做「按球队名记忆」：跨级别升降级会换整个联赛池子，
   偏移量属于「当前这个级别的 20 个池位」，换级别时清零重来
   （新联赛的班底本来就是另一批人，带着旧偏移没有意义）。 */
function squadShiftOf(g){
  const gg=g||G;
  if(!gg) return null;
  if(!Array.isArray(gg.squadShift)||gg.squadShift.length!==20) gg.squadShift=new Array(20).fill(0);
  return gg.squadShift;
}
/* 推进一季班底漂移。返回本季的偏移数组（stable 档返回全 0 且不掷骰）。
   调用时机：advanceSeason 里、createLeague 之前。 */
function advanceSquadDrift(g){
  const gg=g||G;
  const arr=squadShiftOf(gg);
  if(!narrativeCfg(gg).squadDrift){
    /* stable：保持全 0（老档若曾是 drama 又改回来，这里也归零） */
    for(let i=0;i<20;i++) arr[i]=0;
    return arr;
  }
  for(let i=0;i<20;i++){
    /* 玩家队永不漂移 —— 你的班底只由 clubBoost 驱动 */
    if(i===gg.clubIdx){ arr[i]=0; continue; }
    const prev=arr[i]||0;
    const next=prev*(1-SQUAD_DRIFT_REVERT)+ri(-SQUAD_DRIFT_STEP,SQUAD_DRIFT_STEP);
    arr[i]=clamp(Math.round(next),-SQUAD_DRIFT_CAP,SQUAD_DRIFT_CAP);
  }
  return arr;
}
/* 换级别（升降级/永久转会）→ 池子换了一批人，偏移清零。
   stable 档同样清零（本来就是 0，无副作用）。 */
function resetSquadShift(g){
  const gg=g||G;
  if(!gg) return;
  gg.squadShift=new Array(20).fill(0);
}

/* ============================================================
   1205.0c · 球员伤病（injuryEvents，仅 drama/brutal）
   ------------------------------------------------------------
   1205.0 P2b 曾做「队友伤停 + 每周播报」，玩家实测反馈：
   模拟赛季里每周出信息太乱，「伤停」措辞吓人，而且伤的是别人，
   跟自己没关系。本版按玩家方案重做 —— 伤病只发生在**你本人**身上：

     · 受伤时弹一次「队医报告」：伤情 + N 周无法上场；
     · 伤期照常训练（训练面板不受限），点「继续」= 看比赛但不能上场，
       比赛结果按「没有你」的球队基本盘结算（AI 泊松，剔除球员份额）；
     · 逐周康复倒数，归零自动复出，定位不因伤缺被降档；
     · 模拟赛季同样只弹一次报告，后续比赛行显示「伤缺」，不再每周播报。

   频率（真实档）：预算制每季最多 2 次（期望约 1~2），
   轻伤 1~2 周（70%）/ 重伤 3~4 周（30%）。
   医疗中心（medicalTier=1）：周数 ×0.7（四舍五入，至少 1 周）——
   「要求改善设施」这条话语权路线的第二个回报。

   三条铁律：
     ① stable 档整段跳过（injuryEvents:false），零 RNG 消耗；
     ② 伤期球队强度 = 基本盘（wTeam 份），球员份额 plAtk/plDef 不兑现，
        与冬窗「没有你的前半程」同一套口径；
     ③ 属性/体能/训练一律不受影响 —— 伤的是出场资格，不是能力。 */
const PLAYER_INJURY_BUDGET = 2;      /* 每季伤病次数硬上限（drama 基准） */
const PLAYER_INJURY_TARGET = 1.4;    /* 每季目标次数（真实档 1~2 次） */
const PLAYER_INJURY_HIT_RATE = 1.25; /* 周概率浮动系数（定标见 injury-1205 探针） */
/* 1205.2 · 每季伤病配额掷骰（第 2 问：drama 没有健康赛季）
   ------------------------------------------------------------
   旧实现：预算恒为 2，每周按固定概率掷，预算只做硬上限。
   480 季实测分布 = 0 次 20.2% / 1 次 31.9% / 2 次 47.9% ——
   近半数赛季双伤，「一个赛季健健康康踢完」成了少数派体验。
   玩家要求：drama 的伤病数量调整为 0~2。

   现在：**季初先掷这一季有几次伤**（0/1/2），再按次数摊到周概率。
   权重 22/40/38 → 期望配额 1.16 次/季；480 季真实路径实测落地
   0 次 39.4% / 1 次 36.7% / 2 次 24.0%（均 0.85 次、伤缺 1.73 周）。
   健康赛季约四成 —— 真实足坛里一个主力整季不进医务室并不罕见，
   但也不是常态；三档都真实出现，玩家能刷到「一季没伤」的完整赛季。
   （落地率低于配额是因为「在伤周 + 康复当周」不掷骰，窗口有损耗，
    权重已按实测反推校准，不是拍脑袋的 30/40/30。）
   brutal 仍走 injuryBudgetMul 加压（2.8 次预算，实测均 1.42 次/季），
   不参与这个分布 —— 「残酷挑战」的伤病更频繁是它的设计承诺。

   随机纪律：掷骰只发生在 newGame / advanceSeason / 首次周结算兜底
   这三个**真实推进点**，stable 档整段跳过（injuryEvents:false），
   一次 rnd() 都不消耗，逐比特基线不变。 */
const PLAYER_INJURY_COUNT_W = [0.22, 0.40, 0.38];  /* 每季 0 / 1 / 2 次的权重 */
/* 掷一季的伤病配额（消耗一次 rnd()）。调用方负责 stable 拦截。 */
function rollInjuryQuota(g){
  const r=rnd();
  let acc=0;
  for(let k=0;k<PLAYER_INJURY_COUNT_W.length;k++){
    acc+=PLAYER_INJURY_COUNT_W[k];
    if(r<acc) return k;
  }
  return PLAYER_INJURY_COUNT_W.length-1;   /* 浮点兜底：权重和不足时取末档 */
}
/* 季初重置伤病配额与预算（newGame / advanceSeason / migrateSave 共用）。
   · drama（injuryBudgetMul=1）：掷 0/1/2 配额，预算 = 配额；
   · brutal（mul>1）：仍走加压预算 BUDGET×mul，配额取预算上取整
     （只作概率分子，不参与「健康赛季」分布 —— 残酷档的承诺是更频繁）。
   stable 不该走到这里（调用方已按 injuryEvents 拦截）；真走到也不掷骰。 */
function resetInjuryQuota(g){
  const gg=g||G;
  if(!gg) return 0;
  const cfg=narrativeCfg(gg);
  if(!cfg.injuryEvents){ gg.injuryQuota=0; gg.injuryBudgetPlayer=0; return 0; }
  const mul=cfg.injuryBudgetMul||1;
  if(mul>1){
    gg.injuryBudgetPlayer=PLAYER_INJURY_BUDGET*mul;
    gg.injuryQuota=Math.ceil(gg.injuryBudgetPlayer);
  }else{
    gg.injuryQuota=rollInjuryQuota(gg);
    gg.injuryBudgetPlayer=gg.injuryQuota;
  }
  return gg.injuryQuota;
}
/* 本季伤病概率的分子（纯读，零 RNG）。
   · drama：季初掷到的配额（0/1/2）—— 配额 0 的赛季整季不掷伤；
   · brutal：**恒为 PLAYER_INJURY_TARGET（1.4）**，与 1205.1 逐比特同口径。
     注意 injuryBudgetMul 只放大**预算上限**（2 → 2.8，允许一季伤 3 次），
     绝不乘进周概率 —— 乘进去实测把 brutal 从 1.42 次/季推到 1.96 次/季，
     整条随机流随之漂移（第三次掷伤提前到第 12 周）。这是踩过的坑，别再犯。
   老档缺 injuryQuota → 按剩余预算上取整兜底，不在读档/预览路径掷骰。 */
function injuryRateTarget(g){
  const gg=g||G;
  if(!gg) return 0;
  if((narrativeCfg(gg).injuryBudgetMul||1)>1) return PLAYER_INJURY_TARGET;
  if(typeof gg.injuryQuota==='number') return gg.injuryQuota;
  return Math.max(0,Math.ceil(gg.injuryBudgetPlayer||0));
}
const PLAYER_INJURY_MINOR_RATE = 0.70; /* 轻伤占比（1~2 周），其余重伤 3~4 周 */
const PLAYER_INJURY_MED_WEEKS = 0.7;   /* 医疗中心：康复周数 ×0.7 */
/* 伤情文案（队医报告用）：按部位分轻伤/重伤两组，掷骰选一条。
   措辞克制 —— 报告要传达「几周能回来」，不是吓唬玩家。 */
const PLAYER_INJURY_MINOR = [
  {name:'肌肉拉伤', note:'大腿后侧肌肉轻度拉伤，跑动没问题，但冲刺会疼。'},
  {name:'脚踝扭伤', note:'落地时崴了一下，韧带没有大碍，肿两天就消。'},
  {name:'撞伤淤青', note:'对抗里挨了一记硬的，骨头没事，就是疼得没法发力。'}
];
const PLAYER_INJURY_MAJOR = [
  {name:'腿筋撕裂', note:'冲刺时腿筋拉伤了，需要完整的康复周期，急不得。'},
  {name:'膝盖挫伤', note:'膝盖被撞了一下，积液要慢慢吸收，这几周不能冒险。'},
  {name:'小腿肌肉伤', note:'小腿肌肉纤维受损，队医说硬上场会拖成老伤。'}
];

/* 当前是否在伤（weeks>0）。纯读，零 RNG。 */
function playerInjured(g){
  const gg=g||G;
  const inj=gg&&gg.playerInjury;
  return !!(inj&&inj.weeks>0);
}
/* 把补强点数灌进联赛表（1204.4 幂等锚点，原 applyInjuries 的补强职责）。
   1205.0c：球队伤病系统已移除，这里只保留「从 baseAtkRaw 重算补强」——
   反复调用不叠乘，stable 档结果与 1204.x 逐比特一致（无伤病倍率时
   原 applyInjuries 做的就是这件事）。 */
function applyClubBoost(g){
  const gg=g||G;
  if(!gg||!gg.league||!Array.isArray(gg.league.teams)) return;
  gg.league.teams.forEach((t,i)=>{
    if(t.baseAtkRaw==null) t.baseAtkRaw=t.baseAtk;
    if(t.baseDefRaw==null) t.baseDefRaw=t.baseDef;
    const rb=(i===gg.clubIdx)?clamp(gg.clubBoost||0,0,REINFORCE_CAP)*REINFORCE_ATK_PER_PT:0;
    t.baseAtk=t.baseAtkRaw*(1+rb); t.baseDef=t.baseDefRaw/(1+rb);
    const wT=(typeof t.wTeam==='number')?t.wTeam:1;
    const wP=(typeof t.wPlayer==='number')?t.wPlayer:0;
    if(t.plAtk!=null&&wP){
      t.atk=Math.min(wT*t.baseAtk+wP*t.plAtk,MATCH_ATK_CAP);
      t.def=Math.max(wT*t.baseDef+wP*t.plDef,MATCH_DEF_FLOOR);
    }else{
      t.atk=t.baseAtk; t.def=t.baseDef;
    }
    t.strength=t.atk/t.def;
  });
}
/* 伤缺观战用的球队强度：剔除球员份额，只留基本盘（含补强）。
   与冬窗补前半程的「wPlayer=0」同一口径 —— 没有你，球队就是基本盘水平。 */
function teamBaseOnly(t){
  if(!t) return {atk:1,def:1};
  const wT=(typeof t.wTeam==='number')?t.wTeam:1;
  return {atk:wT*(t.baseAtk!=null?t.baseAtk:(t.atk||1)),
          def:wT*(t.baseDef!=null?t.baseDef:(t.def||1))};
}
/* 观战比赛对象：played:false + injured:true。
   比分由调用方按「无你」强度掷出（联赛走 simMatch 内泊松，杯赛走 cupSimAITie）。
   rating 给 6.0 只是占位 —— recordMatch/月报/成长全部被 played:false 挡住。 */
function spectateResult(g,score,extra){
  const gg=g||G;
  const inj=gg.playerInjury||{};
  return Object.assign({
    played:false,injured:true,starter:false,benchOn:false,onMinute:0,
    goals:0,assists:0,keyPasses:0,tackles:0,concededPersonal:0,cleanSheet:false,
    contribution:{atk:0,org:0,def:0},rating:6.0,motm:false,startRating:6.0,
    score:[score[0],score[1]],win:score[0]>score[1],draw:score[0]===score[1],
    opp:null,isHome:true,rawCA:calcCA(gg),effCA:0,
    fitBefore:gg.fitness,fitAfter:gg.fitness,fitCost:0,
    minutes:0,subbed:false,subMinute:0,roleId:gg.roleId,beats:[],bonus:[],
    form:1,injuryWeeks:inj.weeks||0,
    xg:{my:0,opp:0}
  },extra||{});
}
/* 推进一周球员伤病（在 applyWeekResult 内、leaguePlayRound 之后调用）：
   ① 在伤 → 本周过后减一周，归零即康复（弹一次「康复」由 UI 读 recovered 标记）；
   ② 健康 → 按预算掷新伤，概率 = 剩余预算 / 剩余周数（期望正好用完预算，
      赛季末不会攒着爆发）。新伤从下一周开始生效 —— 本周比赛已经踢完。
   stable 档整段跳过，零 RNG。返回 {fresh,recovered}（UI 弹窗用）。 */
function advancePlayerInjury(g,weeksLeft){
  const gg=g||G;
  const out={fresh:null,recovered:false};
  if(!gg) return out;
  if(!narrativeCfg(gg).injuryEvents){
    /* stable：清空（老档若曾开过 drama，读回来也不该留着伤） */
    gg.playerInjury=null;
    return out;
  }
  const total=gg.league&&gg.league.schedule?gg.league.schedule.length:38;
  const left=Math.max(1,typeof weeksLeft==='number'?weeksLeft:total);
  const inj=gg.playerInjury;
  if(inj&&inj.weeks>0){
    inj.weeks--;
    if(inj.weeks<=0){
      gg.playerInjury=null;
      out.recovered=true;
      /* 康复当周不掷新伤 —— 刚复出就再伤是纯负体验，也给一周缓冲 */
      return out;
    }
    return out;   /* 在伤不叠加 */
  }
  if(typeof gg.injuryBudgetPlayer!=='number')
    gg.injuryBudgetPlayer=PLAYER_INJURY_BUDGET*(narrativeCfg(gg).injuryBudgetMul||1);
  if(gg.injuryBudgetPlayer<=0) return out;
  /* 1205.2：概率分子改为**本季配额**（drama 季初掷 0/1/2，brutal 仍 TARGET×mul）。
     ------------------------------------------------------------
     旧版分子恒为 PLAYER_INJURY_TARGET=1.4，预算 2 只做硬上限 ——
     480 季实测 0 次 20.2% / 1 次 31.9% / 2 次 47.9%，近半赛季双伤，
     玩家反馈「drama 没有健康赛季」。现在配额 0 的那一季预算也是 0，
     被上方 `injuryBudgetPlayer<=0` 直接拦掉 —— 整季零掷骰、零伤病。
     系数 HIT_RATE 保留：补偿「在伤/康复周跳过掷骰」损失的窗口，
     让配额 1/2 的赛季真的把配额用完，而不是拖到季末还剩着。
     剩余预算仍是硬上限（≤2 次/季），不参与概率。 */
  const p=clamp(injuryRateTarget(gg)/total*PLAYER_INJURY_HIT_RATE,0,1);
  if(p<=0) return out;
  if(rnd()>=p) return out;
  gg.injuryBudgetPlayer=Math.max(0,gg.injuryBudgetPlayer-1);
  const minor=rnd()<PLAYER_INJURY_MINOR_RATE;
  const pool=minor?PLAYER_INJURY_MINOR:PLAYER_INJURY_MAJOR;
  const info=pool[ri(0,pool.length-1)];
  let weeks=minor?ri(1,2):ri(3,4);
  if((gg.medicalTier||0)>0) weeks=Math.max(1,Math.round(weeks*PLAYER_INJURY_MED_WEEKS));
  gg.playerInjury={weeks,total:weeks,minor,name:info.name,note:info.note,
    week:total-left+1,reported:false};
  out.fresh=gg.playerInjury;
  return out;
}

/* ============================================================
   1205.1 P3 · 教练实体 / 管理层谈话 / 队长袖标（coachSystem）
   ------------------------------------------------------------
   三件事共用一个开关 narrativeCfg().coachSystem（drama + brutal 为 true）。
   stable 档整段跳过，**一次 rnd() 都不消耗** —— 这是本作的随机铁律，
   所有平衡回归与 stable 逐比特基线都靠它。

   ① 教练实体 G.coach = {name, style, tenure, seasons, trust, sackRisk}
      · 开档掷一次名字与风格，之后跟着存档走（绝不现抽 —— 现状面板
        每帧都读它，现抽会让预览消耗 RNG）；
      · 风格给位置适配倍率（COACH_STYLES.fit，±6%），乘在个人产出上；
      · 每季末看成绩：连续低于集团预期就下课，换帅时**定位重评一次**。
   ② 管理层谈话 G.boardTalk（待弹）+ G.boardGoal（本季目标）
      · 半程（第 19 轮后）成绩明显低于预期 → 约谈，给「后半程爬到第 N 名」；
      · 达成：声望 +6、下一季话语权表现分不受影响（走既有 rep 通道）；
      · 未达成：冬窗被挂牌 —— 母队愿意听报价，示好门槛下调（见 boardListed）。
   ③ 队长袖标 G.captain = {season, round} | null
      · 年资 ≥3 季 + 核心定位 + 近况达标 → 授予；转会/掉出核心即摘掉；
      · 回报：话语权 +10、球队整体 xG ×1.02（更衣室加成）。

   随机纪律：所有掷骰只发生在「赛季推进」「周结算」这两个真实推进点，
   预览/渲染/报价路径一律零消耗。 */
const COACH_STYLE_FIT_DEFAULT=1.00;
/* 下课判定：**累积压力制**，不是「连续 N 季」。
   ------------------------------------------------------------
   探针实测（12 季 ×6 种子，弱画像 T5 不训练）：初版「连续 2 季差 4 名」
   零下课。根因是集团每季按上季排名洗牌 —— 踢得差的队下季被划进
   保级集团（预期第 18），于是「差 4 名」几乎不可能连续两季成立，
   压力永远攒不起来，教练成了终身制。
   改为压力分累积：不达标 +1（差得多 +2），达标 −1（不清零）。
   攒到 3 分下课 —— 允许中间有一季喘息，但长期不行就是不行。
   这才对得上真实足坛：教练不是因为「连续两年第 18」下课，
   是因为「三年里两年没达到董事会的最低要求」。 */
const COACH_SACK_PATIENCE=3;      /* 压力分攒到 N 分下课 */
const COACH_SACK_GAP=4;           /* 名次比季前锁定预期差 N 名算「不达标」 */
const COACH_SACK_GAP_BAD=8;       /* 差 N 名算「崩盘」，一次 +2 分 */
const COACH_TRUST_BASE=55;        /* 新帅上任的基础信任 */
const BOARD_TALK_ROUND=19;        /* 半程约谈（与冬窗开窗同轮） */
const BOARD_TALK_GAP=5;           /* 半程名次比预期差 N 名才约谈 */
const BOARD_GOAL_GAIN=3;          /* 目标 = 当前名次往前爬 N 名 */
const BOARD_REP_OK=6;             /* 达成目标的声望奖励 */
const BOARD_REP_FAIL=4;           /* 未达成的声望损失 */
const LEGEND_REP_MIN=80;          /* 1205.18 C4a：传奇压力门槛（球员声望） */
const BOARD_LIST_DISCOUNT=12;     /* 挂牌期示好门槛下调（兴趣值加分） */
const CAPTAIN_TENURE_MIN=3;       /* 袖标年资门槛（连续留队 3 季） */
const CAPTAIN_RATING_MIN=6.9;     /* 袖标近况门槛（近 5 场均分） */
const CAPTAIN_VOICE_BONUS=10;     /* 袖标话语权加分 */
const CAPTAIN_TEAM_XG=1.02;       /* 袖标更衣室加成：球队整体期望 ×1.02 */

/* 当前教练的风格定义（无教练 → null，所有倍率取 1）。纯读，零 RNG。 */
function coachStyleOf(g){
  const gg=g||G;
  if(!gg||!narrativeCfg(gg).coachSystem) return null;
  const c=gg.coach;
  return (c&&COACH_STYLE_BY_ID[c.style])||null;
}
/* 教练风格对**你这个位置**的适配倍率。stable / 无教练 → 1.00。
   乘在 persGoalExpect 的 raw 上（与战术倾斜同一挂点），
   不碰球队基本盘 —— 教练改变的是「怎么用你」，不是队友变强变弱。 */
function coachFitMul(g){
  const gg=g||G;
  const s=coachStyleOf(gg);
  if(!s||!gg) return COACH_STYLE_FIT_DEFAULT;
  const v=s.fit[gg.position];
  return (typeof v==='number'&&v>0)?v:COACH_STYLE_FIT_DEFAULT;
}
/* 掷一位新教练（消耗 RNG：2 次 pick 名字 + 1 次 pick 风格 + 1 次 tenure）。
   只在开档与换帅时调用，绝不进渲染路径。 */
function rollCoach(g,seasons){
  const gg=g||G;
  const st=pick(COACH_STYLES);
  return {
    name:pick(COACH_SURNAMES)+pick(COACH_GIVEN),
    style:st.id,
    tenure:ri(1,3),          /* 已在这支队干了几年（老帅上任也有履历） */
    seasons:seasons||0,      /* 带你的季数 */
    trust:COACH_TRUST_BASE,
    badSeasons:0
  };
}
/* 开档/读档兜底：coachSystem 档必须有教练实体。 */
function ensureCoach(g){
  const gg=g||G;
  if(!gg) return null;
  if(!narrativeCfg(gg).coachSystem){ gg.coach=null; return null; }
  if(!gg.coach||typeof gg.coach!=='object'||!COACH_STYLE_BY_ID[gg.coach.style]){
    gg.coach=rollCoach(gg,0);
  }
  return gg.coach;
}
/* 教练信任度（纯读）：基础分 + 近况偏移，钳 0~100。
   与现状面板的「教练态度」文案同源，但这里是数值，供袖标/谈话判定用。 */
function coachTrustOf(g){
  const gg=g||G;
  const c=gg&&gg.coach;
  if(!c) return 0;
  const rs=(gg.seasonStats&&Array.isArray(gg.seasonStats.ratings))?gg.seasonStats.ratings:[];
  const recent=rs.slice(-5);
  const avg=recent.length?recent.reduce((a,b)=>a+b,0)/recent.length:6.3;
  return clamp(Math.round((c.trust||COACH_TRUST_BASE)+(avg-6.3)*8),0,100);
}
/* 集团预期名次（董事会/球迷的标尺）：与现状面板 st-team-expect 同源。 */
function boardExpectPos(g){
  const gg=g||G;
  if(!gg) return 10;
  const b=TEAM_BANDS.find(x=>x.id===bandOf(gg.clubTier,gg.clubIdx));
  return b?b.basePos:12;
}
/* 季前锁定董事会预期名次（每季只锁一次，幂等，零 RNG）。
   ------------------------------------------------------------
   为什么必须锁：bandOf 直读运行时联赛的集团归属，而集团每季按上季
   真实排名洗牌（leagueGroupShuffle）。于是「上季第 2 名」的队新赛季
   被划进争冠集团（预期第 2），「上季垫底」的队被划进保级集团（预期第 18）——
   拿这个**赛后才知道的**标尺去考核赛季，等于「你上季踢得好，
   所以这季必须更好」，探针实测预期名次在 2/6/12/18 之间乱跳，
   强画像也照样被判不达标。
   正确口径：赛季开打前按**当时的集团归属**锁一个数，整季不变。
   调用点：genFixture（赛季真正开起点，viewRound=0）。 */
function lockBoardExpect(g){
  const gg=g||G;
  if(!gg) return 0;
  if(gg.boardExpectSeason===gg.season&&typeof gg.boardExpectPos==='number'&&gg.boardExpectPos>0)
    return gg.boardExpectPos;
  gg.boardExpectSeason=gg.season;
  /* 标尺口径：**上季真实名次 + 2 的容差**，首季用集团基准。
     ------------------------------------------------------------
     为什么不用「本季集团基准」：集团每季按上季排名洗牌
     （leagueGroupShuffle），上季第 9 的队本季被划进保级组 → 基准第 18 →
     再拿第 9 就算「超额 9 名」。标尺跟着成绩自动降级，
     压力永远攒不起来（探针实测 12 季 ×6 种子零下课）。
     真实董事会的口径是「去年第 9，今年至少别掉出前 11」——
     进步有奖励、退步要问责，与洗牌后的集团标签无关。
     +2 容差：允许小幅波动，不至于一年掉两名就换帅。 */
  const hist=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  const last=(hist&&typeof hist.standing==='number')?hist.standing:0;
  /* ------------------------------------------------------------
     1205.18 C4a · 传奇压力（drama/brutal 专属，stable 恒不触发）
     ------------------------------------------------------------
     取证（48 seed，_probe-c4a-120518.js）：v14 原文「rep>80 后预期
     钳到冠军/双冠（≤2/≤1）」是**必死设计** —— rep>80 赛季 standing≤2
     仅 12%，钳 ≤2 不达标面 88%。根因：rep 是**球员声望**，standing 是
     **球队名次**，genius 个人 rep>80 时球队平均 standing 7.9（不是
     豪门）——「球员传奇」不等于「球队必须夺冠」，口径错配。
     正解：**容差收紧**。rep>80 且上季同级 → 容差 +2 改 +0
     （expect=上季名次，不再允许退步）。实测不达标面 19%→24%（+4pp）、
     崩盘 9%→16%（+7pp），而 standing≤上季（真不退步）占 48% ——
     压力真实抬升，真传奇仍能达标。
     作用面：brutal genius rep>80 到达率 42%、平均到达季 16.4（生涯
     后段）、停留 1.9 季；hometown 0%（rep 峰值 34，碰不到）。
     随机流：纯读 rep/history，零 RNG；stable 无 coachSystem 整段跳过。
     升级/降级季（tier 变了）不收紧 —— 新联赛的标尺本来就该重置。 */
  const legendPressure=narrativeCfg(gg).coachSystem
    &&(gg.rep||0)>LEGEND_REP_MIN&&last>0
    &&hist&&typeof hist.tier==='number'&&hist.tier===gg.clubTier;
  const tol=legendPressure?0:2;
  gg.boardExpectPos=last>0?clamp(last+tol,1,20):boardExpectPos(gg);
  /* 首次触发传奇压力 → 季前告知（走既有教练新闻链：toast/成绩单）。
     只报一次（boardLegend 旧值 false → true 才发），零 RNG 纯写。 */
  if(legendPressure&&gg.boardLegend!==true){
    if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
    gg.pendingCoachNews.push({kind:'legendOn',season:gg.season,expect:gg.boardExpectPos});
    pushEvent(gg,{type:'board',season:gg.season,round:0,
      text:`你的声望已经让董事会不再容忍退步 —— 本季预期第 ${gg.boardExpectPos} 名（上季名次，没有容差）。`});
  }
  gg.boardLegend=legendPressure;   /* 供 UI 披露「传奇压力」标记 */
  return gg.boardExpectPos;
}
/* 当前联赛名次（没开踢 → 预期名次，避免开局第 1 轮就被约谈）。 */
function boardCurrentPos(g){
  const gg=g||G;
  if(!gg||!gg.league) return boardExpectPos(gg);
  const me=gg.league.teams[gg.clubIdx];
  if(!me||(me.pl||0)<6) return boardExpectPos(gg);
  return clamp(leaguePos(gg.league,gg.clubIdx),1,20);
}
/* 袖标是否在身（纯读）。stable 恒 false。 */
function isCaptain(g){
  const gg=g||G;
  return !!(gg&&narrativeCfg(gg).coachSystem&&gg.captain);
}
/* 袖标的更衣室加成：球队整体期望倍率。无袖标 → 1。 */
function captainXgMul(g){
  return isCaptain(g)?CAPTAIN_TEAM_XG:1;
}
/* 挂牌状态（管理层目标未达成 → 母队愿意听报价）。纯读，零 RNG。 */
function boardListed(g){
  const gg=g||G;
  return !!(gg&&narrativeCfg(gg).coachSystem&&gg.boardListed);
}
/* 周结算后推进教练/管理层/袖标（在 applyWeekResult 内调用）。
   全程确定性 —— 判定读的都是已入账的名次与评分，不掷骰。
   返回 {boardTalk} 供 UI 弹窗；换帅只在赛季推进里发生（见 advanceCoachSeason）。 */
function advanceCoachWeek(g){
  const gg=g||G;
  const out={boardTalk:null};
  if(!gg||!narrativeCfg(gg).coachSystem) return out;
  ensureCoach(gg);
  const round=(typeof viewRound==='number')?viewRound:(gg.viewRound||0);
  /* 兜底：赛季开起点（genFixture）没锁过预期名次时补锁一次。
     正常路径由 lockBoardExpect 在 viewRound=0 时锁定。 */
  lockBoardExpect(gg);
  /* ---- 管理层半程约谈：只在第 19 轮结算后判定一次 ---- */
  if(round===BOARD_TALK_ROUND&&!gg.boardTalkDone){
    gg.boardTalkDone=true;
    const expect=boardExpectPos(gg), now=boardCurrentPos(gg);
    if(now-expect>=BOARD_TALK_GAP){
      const target=clamp(now-BOARD_GOAL_GAIN,1,20);
      gg.boardGoal={season:gg.season,from:now,target,expect,met:null};
      gg.boardTalk={kind:'warn',season:gg.season,round,from:now,target,expect,reported:false};
      out.boardTalk=gg.boardTalk;
      pushEvent(gg,{type:'board',season:gg.season,round,
        text:`半程第 ${now} 名，远低于董事会预期的第 ${expect} 名。管理层要求后半程爬到第 ${target} 名。`});
    }
  }
  /* ---- 袖标授予/剥夺：每轮判定，确定性 ---- */
  const rs=(gg.seasonStats&&Array.isArray(gg.seasonStats.ratings))?gg.seasonStats.ratings:[];
  const recent=rs.slice(-5);
  const avg=recent.length?recent.reduce((a,b)=>a+b,0)/recent.length:0;
  const eligible=(gg.tenureSeasons||0)>=CAPTAIN_TENURE_MIN
    && gg.roleId==='key' && recent.length>=5 && avg>=CAPTAIN_RATING_MIN
    && !playerInjured(gg);
  if(eligible&&!gg.captain){
    gg.captain={season:gg.season,round};
    pushEvent(gg,{type:'captain',season:gg.season,round,
      text:`教练把队长袖标交给了你。更衣室里，你说话开始有分量。`});
    if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
    gg.pendingCoachNews.push({kind:'captainOn',season:gg.season,round});
  }else if(gg.captain&&(gg.roleId!=='key'||(gg.tenureSeasons||0)<CAPTAIN_TENURE_MIN)){
    /* 掉出核心 / 年资断档 → 袖标交还（伤缺不摘，那是临时状态） */
    gg.captain=null;
    pushEvent(gg,{type:'captain',season:gg.season,round,
      text:`定位调整后，队长袖标交给了别人。袖标跟着位置走，不是终身荣誉。`});
    if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
    gg.pendingCoachNews.push({kind:'captainOff',season:gg.season,round});
  }
  return out;
}
/* 赛季推进：教练任期 +1、成绩不达标累计、必要时换帅 + 定位重评。
   调用点：advanceSeason 内、refreshRole 之后（定位重评要覆盖它）。
   返回 {sacked, newCoach, roleFrom, roleTo} 供 UI 汇总提示。
   stable 档整段跳过，零 RNG。 */
function advanceCoachSeason(g,summary){
  const gg=g||G;
  const out={sacked:false,newCoach:null,roleFrom:null,roleTo:null,goalMet:null};
  if(!gg||!narrativeCfg(gg).coachSystem){ gg.coach=null; return out; }
  ensureCoach(gg);
  /* 赛季号权威取 seasonSummary.season —— advanceSeason 在调用本函数之前
     已经 G_.season++，直接读 gg.season 会拿到**新**赛季号，
     导致本季目标永远匹配不上（等于目标系统静默失效）。 */
  const sNo=(summary&&typeof summary.season==='number')?summary.season:gg.season;
  /* ---- 管理层目标结算（本季有没有爬到目标名次） ---- */
  if(gg.boardGoal&&gg.boardGoal.season===sNo&&summary){
    const finalPos=clamp(summary.standing||boardCurrentPos(gg),1,20);
    const met=finalPos<=gg.boardGoal.target;
    gg.boardGoal.met=met;
    out.goalMet=met;
    if(met){
      gg.rep=clamp((gg.rep||0)+BOARD_REP_OK,0,100);
      gg.boardListed=false;
      pushEvent(gg,{type:'board',season:sNo,round:38,
        text:`后半程爬到第 ${finalPos} 名，兑现了对管理层的承诺。董事会很满意。`});
    }else{
      gg.rep=clamp((gg.rep||0)-BOARD_REP_FAIL,0,100);
      /* 挂牌：母队愿意听报价 —— 下一个窗口的示好门槛下调 */
      gg.boardListed=true;
      pushEvent(gg,{type:'board',season:sNo,round:38,
        text:`最终第 ${finalPos} 名，没达到承诺的第 ${gg.boardGoal.target} 名。管理层把你放上了转会名单。`});
    }
    if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
    gg.pendingCoachNews.push({kind:met?'goalMet':'goalFail',season:sNo,
      pos:finalPos,target:gg.boardGoal.target});
    gg.boardGoal=null;
  }
  /* ---- 教练任期与下课 ---- */
  const c=gg.coach;
  c.seasons=(c.seasons||0)+1;
  c.tenure=(c.tenure||0)+1;
  /* 考核标尺用**赛季开头锁下的**预期名次（见 advanceCoachWeek），
     不是重建后的新集团 —— 否则升级季必然被判不达标。 */
  const expect=(typeof gg.boardExpectPos==='number')?gg.boardExpectPos:boardExpectPos(gg);
  const finalPos=clamp((summary&&summary.standing)||expect,1,20);
  /* brutal 的下课线更严：差 1 档就算不达标（sackLineShift） */
  const gap=COACH_SACK_GAP-(narrativeCfg(gg).sackLineShift||0)*2;
  const diff=finalPos-expect;
  /* 累积压力：崩盘 +2 / 不达标 +1 / 达标 −1（下限 0，不清零）。
     见 COACH_SACK_PATIENCE 注释 —— 连续制在集团洗牌下永远攒不满。 */
  const delta=diff>=COACH_SACK_GAP_BAD?2:diff>=gap?1:-1;
  c.badSeasons=clamp((c.badSeasons||0)+delta,0,COACH_SACK_PATIENCE);
  /* 信任度随成绩走（下一季的基础值） */
  c.trust=clamp(Math.round(COACH_TRUST_BASE+(expect-finalPos)*4),20,90);
  if((c.badSeasons||0)>=COACH_SACK_PATIENCE){
    const old=c.name;
    out.sacked=true;
    out.roleFrom=gg.roleId;
    gg.coach=rollCoach(gg,0);
    out.newCoach=gg.coach;
    /* 换帅 = 定位重评一次：新帅按自己的风格与你的能力重新排位置。
       不是无脑降档 —— 风格适配你的位置且能力够，反而可能升。 */
    const fit=coachFitMul(gg);
    const st=caStars(calcCA(gg),gg.clubTier);
    const req=BAND_ROLE_REQ[bandOf(gg.clubTier,gg.clubIdx)]||0;
    const s=(st-req)+(fit-1)*4;      /* 风格适配折算成 ±0.24 星的印象分 */
    let to=s>=4.2?'key':s>=3.5?'starter':'squad';
    /* 只允许变动一档：新帅再看不顺眼也不会把核心直接打成替补 */
    const oi=ROLE_ORDER.indexOf(gg.roleId), ni=ROLE_ORDER.indexOf(to);
    if(oi>=0&&ni>=0&&Math.abs(ni-oi)>1) to=ROLE_ORDER[oi+(ni>oi?1:-1)];
    if(to!==gg.roleId){
      gg.rolePrev=gg.roleId; gg.roleId=to;
      gg.roleChangeCd=ROLE_CHANGE_COOLDOWN;
      gg.lowStreakLog=[];
      out.roleTo=to;
      gg.roleTalk={from:out.roleFrom,to,dir:ROLE_ORDER.indexOf(to)>oi?'up':'down',
        round:0,season:sNo,newCoach:true};
    }
    pushEvent(gg,{type:'coachChange',season:sNo,round:0,
      text:`${old}下课了。新帅${gg.coach.name}上任，打法是${COACH_STYLE_BY_ID[gg.coach.style].name}。`});
    if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
    gg.pendingCoachNews.push({kind:'sack',season:sNo,old,
      name:gg.coach.name,style:COACH_STYLE_BY_ID[gg.coach.style].name,
      roleFrom:out.roleFrom,roleTo:out.roleTo});
    /* 换帅不摘袖标（袖标看年资与定位，上面已按新定位判过） */
  }
  gg.boardTalkDone=false;   /* 新赛季半程可以再约谈一次 */
  return out;
}
/* 取走待提示的教练/管理层/袖标消息（取出即清）。 */
function takeCoachNews(g){
  const gg=g||G;
  const arr=(gg&&Array.isArray(gg.pendingCoachNews))?gg.pendingCoachNews:[];
  if(gg) gg.pendingCoachNews=[];
  return arr;
}
/* 教练/管理层/袖标消息的单一文案来源（1205.4 F1）。
   ------------------------------------------------------------
   病因：同一份消息在 finishSeason（赛季末串播）与 flushCoachNews
   （周中袖标）各写一遍措辞，两张皮；且 finishSeason 用 setTimeout
   串播（1200+i*2600），被 3200ms 单例 toast 互相覆盖 —— 换帅/目标
   结算这类关键新闻玩家根本读不到。
   修法：文案收敛到本函数（措辞与旧 flushCoachNews 逐字一致），
   赛季末改走成绩单 rp-news 行持久展示（见 ui.showSeasonReport），
   周中袖标仍走 flushCoachNews toast（轻量好消息，不打断）。
   纯函数，零 RNG，不读 G（消息对象自带全部字段）。 */
function coachNewsText(n){
  if(!n||!n.kind) return '';
  switch(n.kind){
    case 'sack':
      return `${n.old}下课，新帅${n.name}上任（${n.style}）${n.roleTo?`，把你调整为${ROLE_PLAN[n.roleTo].name}`:''}`;
    case 'goalMet':
      return `赛季末第 ${n.pos} 名，兑现了对管理层的承诺（声望 +${BOARD_REP_OK}）`;
    case 'goalFail':
      return `赛季末第 ${n.pos} 名，没达到承诺的第 ${n.target} 名 —— 你被放上转会名单`;
    case 'captainOn':
      return '教练把队长袖标交给了你：话语权 +10，队友为你多跑一步';
    case 'captainOff':
      return '定位变动，队长袖标交给了别人';
    case 'legendOn':
      /* 1205.18 C4a：传奇压力首次生效的季前告知（只报一次） */
      return `声望已让董事会不再容忍退步：本季预期第 ${n.expect} 名（上季名次，没有容差）`;
    case 'euroOn':
      /* 1205.19 C1：拿到欧洲冠军杯资格的季前告知（只报一次）。
         说清「上季第几换来的」+「首轮第几周」，不承诺任何数值。 */
      return `上季英超第 ${n.pos} 名换来了欧洲冠军杯席位：十六强在第 ${n.week} 周，一场定生死`;
    case 'euroOff':
      /* 资格丢失（上季掉出前 4 / 降级）—— 只在**上季确实打过**欧战时报，
         避免「从没资格过」的档每季刷屏。 */
      return `上季英超第 ${n.pos} 名，没能保住欧洲冠军杯席位 —— 今年只有国内战线`;
    default:
      return '';
  }
}
/* ============================================================
   1205.19 C1 · 欧洲冠军杯资格播报（drama/brutal 专属，零 RNG）
   ------------------------------------------------------------
   为什么要有这一条：欧战资格是「上季名次换来的」，但玩家在赛季推进时
   只看到成绩单上一行「英超前三，声望 +3」。多出来的那条战线从哪来、
   为什么今年没有了，都得说清楚 —— 否则欧战就成了凭空冒出来的赛事。

   口径（与 cupEuroQualified 同源，不复制第二份判定）：
     · 拿到资格 → euroOn（报上季名次 + 首轮周次）
     · 丢掉资格 → euroOff，**但只在上季确实打过欧战时报**
       （读 cupHistory.euro.joined）。从没资格过的档不会每季刷屏。
   幂等：同一赛季只报一次（euroNewsSeason 标记）。
   随机流：纯读 history / cupHistory / cups，零 rnd()。
     stable 档 euroCup:false → cupEuroQualified 恒 false，
     且 cupHistory.euro 恒不存在 → 两个分支都不进，整段零输出。
   写入：pendingCoachNews（走既有 toast / 成绩单新闻链）+ pushEvent
     （type='euro'，生涯大事记可回看）。**不写 type='board'** ——
     那会让 p8 C3a 的 board 事件计数锁（5 处）失真，且语义上
     欧战资格不是董事会态度。
   ============================================================ */
function announceEuroQualify(g){
  const gg=g||G;
  if(!gg) return null;
  if(!narrativeCfg(gg).euroCup) return null;
  if(gg.euroNewsSeason===gg.season) return null;
  const hist=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  /* 上季不在英超 → 无从谈「保住/丢掉席位」，整段跳过（升班马首季） */
  if(!hist||typeof hist.tier!=='number'||hist.tier!==1) return null;
  const pos=(typeof hist.standing==='number')?hist.standing:0;
  if(pos<1) return null;
  const on=cupEuroQualified(gg);
  const prevJoined=!!(gg.cupHistory&&gg.cupHistory.euro&&gg.cupHistory.euro.joined);
  if(!on&&!prevJoined) return null;
  gg.euroNewsSeason=gg.season;
  if(!Array.isArray(gg.pendingCoachNews)) gg.pendingCoachNews=[];
  if(on){
    const week=CUP_DEFS.euro.rounds[0].week;
    gg.pendingCoachNews.push({kind:'euroOn',season:gg.season,pos,week});
    pushEvent(gg,{type:'euro',season:gg.season,round:0,
      text:`上季英超第 ${pos} 名，球队拿到了欧洲冠军杯席位。十六强在第 ${week} 周，单场淘汰，输了就回家。`});
    return {on:true,pos,week};
  }
  gg.pendingCoachNews.push({kind:'euroOff',season:gg.season,pos});
  pushEvent(gg,{type:'euro',season:gg.season,round:0,
    text:`上季英超第 ${pos} 名，没能保住欧洲冠军杯席位。今年的战线只剩国内。`});
  return {on:false,pos};
}
/* 生涯大事记账本（1205.4 F1）：引擎一直在写 eventsLog（定位变动/
   管理层约谈/袖标/换帅），但 UI 从未消费 —— 关键新闻 toast 播完即
   焚，玩家无法回看。新增 pushEvent 统一入口：容量封顶 200（防存档
   膨胀），保留最新。写入语义不变（type/season/round/text 四字段），
   只是把裸 push 收敛到带容量管理的单一函数。 */
const EVENTS_LOG_CAP=200;
function pushEvent(g,e){
  const gg=g||G;
  if(!gg||!e||typeof e.text!=='string') return;
  if(!Array.isArray(gg.eventsLog)) gg.eventsLog=[];
  gg.eventsLog.push(e);
  if(gg.eventsLog.length>EVENTS_LOG_CAP) gg.eventsLog.splice(0,gg.eventsLog.length-EVENTS_LOG_CAP);
}

/* ============================================================
   1205.16 B2 · 关键战后果（新闻 + 管理层反应，零数值）
   ------------------------------------------------------------
   病因（v14 全面检视 B2）：关键战在主界面打了标（keyMatchOf 三处
   消费：赛程格 / 下一场 / 模拟停下），踢完之后**什么都没有** ——
   争冠生死战赢下来与第 12 轮赢个中游队，玩家读到的是同一行比分。
   「这场不一样」只在赛前成立，赛后没有后果，标记就成了装饰。

   口径裁定（取证探针 tools/_probe-b2-120516.js，纪律 15：
   旧报告是线索不是工单）：
   ① **董事会没有信任度数值载体**：G 上只有 boardTalk / boardGoal /
      boardTalkDone / boardListed / boardExpectSeason / boardExpectPos，
      `boardTrust` 全仓零命中；信任度是**教练**的 coach.trust。
      v14 原文「保级关键战负 → 董事会信任 −N」是口径错配 ——
      本批管理层反应只做**文案层**（读既有 boardGoal / boardListed）。
   ② **真实开局德比恒 0 场**：isDerby 按队名配对，leagues.js 把玩家
      池位队名换成出身队名（达根汉姆 / 罗瑟汉姆 / 斯旺西），三支都不在
      DERBY_PAIRS 的 21 对里。主力是争冠 / 升级 / 保级 / 杯赛四类；
      德比分支仍实现（转会到那些队就生效），但不按「主角」写文案权重。
   ③ **不复用 buildTransferNews**：它内部 pick/rnd 消耗主流随机。
      本批走固定模板 + pushEvent，零 RNG。
   ④ **判定同源**：直接调 keyMatchOf(g)，不复制第二份判定。
      必须在 viewRound 自增**之前**采样（keyMatchOf 读 viewRound+1）——
      与 UI 打标 / 模拟停下用的是同一时刻、同一函数。

   本批零数值：不动 rep / coach.trust / 兴趣 / 转会门槛，
   只写 eventsLog 文案。数值版（声望 ±2）留待感知收益验证后单变量释放。
   ⑤ **三档都写账本，但 stable 只有中性新闻**：关键战后果有三条
      展示通道（终场卡 / 过场行 / 现状面板），全部读 eventsLog 且
      与 coachSystem 无关 —— 所以 stable 写了也读得到，不能照抄
      1205.8 N5「stable 读不到就不写」的结论（那条只对生涯大事记成立）。
      管理层反应那一半天然为空：stable 的 boardGoal 恒 null、
      boardListed() 走 narrativeCfg 恒 false。
   ============================================================ */
/* 每季关键战新闻条数封顶（防刷屏 / 防存档膨胀）。
   实测定标（探针同源循环，三身份 ×3 seed ×4 季 + tier4 + 德比反事实，
   共 115 个赛季样本）：每季关键战场次 max=13、分布集中在 0~9。
   取 12：覆盖绝大多数赛季（不砍真实高光），又给「连续保级生死战」
   这类极端画像一个硬上限。德比另有天然封顶 —— 双循环赛程每季
   每个德比对手恰好 2 场，无法靠反复刷同一场套利。 */
const KEY_NEWS_CAP=12;
/* 五类关键战 × 三种结果的固定新闻模板（单一文案来源，零 RNG）。
   ------------------------------------------------------------
   文案铁律（本批最重要的约束）：
     · **零数值承诺**：不出现「声望 +N」「信任 −N」「兴趣 +N」——
       本批一个数值都没改，写了就是假承诺（v14 fail 条款）。
     · 不出现「实力/能力下降」类措辞（沿用 1205.15 B1 的纪律）。
     · 说后果，不重复比分（比分在终场卡与过场行里已经有了）。
   杯赛按**最终晋级方**判胜负（点球赢了但比分是平局，不能说平），
   夺冠单独一条 —— 后面已经没有下一轮了，说「晋级」是错的。 */
const KEY_NEWS_TEXT={
  derby:{
    win:'德比赢下来了 —— 这座城市的口水今天站在你这边，更衣室里没人再提那座城市另一头的名字。',
    draw:'德比踢平了 —— 两边都没拿到炫耀的资本，看台上那口气谁也没松下来。',
    lose:'德比输了 —— 接下来一整周，这座城市另一头的歌声都会飘进训练场。'
  },
  title:{
    win:'争冠关键战拿下 —— 命运攥回了自己手里，积分榜上那几分现在是你的底气。',
    draw:'争冠关键战只拿到一分 —— 追赶者还在身后，谁都没被甩开。',
    lose:'争冠关键战失手 —— 主动权交到了对手手里，剩下的轮次得看别人脸色。'
  },
  promo:{
    win:'升级卡位战赢了 —— 直升区的位置又稳了一格，下赛季在哪踢球，你自己说了算。',
    draw:'升级卡位战打平 —— 直升区还在眼前，但这一分不足以把门推开。',
    lose:'升级卡位战输了 —— 直升区边缘的位置被人挤掉，附加赛的阴影压了过来。'
  },
  releg:{
    win:'保级生死战赢下来了 —— 降级区的悬崖边往后退了一步，更衣室终于能喘口气。',
    draw:'保级生死战只拿一分 —— 悬崖边还在脚下，剩下的轮次一场都松不得。',
    lose:'保级生死战输了 —— 降级区又往下陷了一格，这个赛季开始闻得到危险的味道。'
  },
  cup:{
    won:'杯赛夺冠 —— 一场定生死的夜晚，你们把奖杯举了起来。',
    win:'杯赛关键轮过关 —— 一场定生死的比赛，你们活到了下一轮。',
    lose:'杯赛关键轮出局 —— 一场定生死的比赛没有第二次机会，这条战线到此为止。'
  }
};
/* 关键战后果新闻（纯函数，零 RNG，不读 G —— 消息对象自带全部字段）。
   返回 '' = 不该有这条新闻（未知 kind / 缺结果）。 */
function keyMatchNewsText(n){
  if(!n||!n.kind) return '';
  const t=KEY_NEWS_TEXT[n.kind];
  if(!t) return '';
  if(n.kind==='cup') return t[n.champion?'won':(n.win?'win':'lose')]||'';
  return t[n.win?'win':(n.draw?'draw':'lose')]||'';
}
/* 管理层对关键战结果的反应（**只有文案，没有数值**）。
   ------------------------------------------------------------
   只读既有状态：boardGoal（半程约谈定下的名次承诺）/ boardListed
   （上季没兑现被挂牌）。两者都没有 → 返回 ''（不编造一个不存在的
   董事会态度）。stable 档 boardGoal 恒 null、boardListed 恒 false
   → 整段无输出，与 1204.x 面板一致。
   注意：这里**不写** gg.rep、不写 coach.trust、不写任何兴趣值。
   反应是「他们说了什么」，不是「他们扣了你几分」。 */
function keyMatchBoardLine(g,km,res){
  const gg=g||G;
  if(!gg||!km||!res) return '';
  const win=res.win, lose=!res.win&&!res.draw;
  const goal=(gg.boardGoal&&gg.boardGoal.season===gg.season)?gg.boardGoal:null;
  const listed=boardListed(gg);
  if(km.kind==='releg'){
    if(goal) return lose
      ?`管理层那边已经有人把这场记进了后半程的账 —— 承诺的第 ${goal.target} 名，现在看着更远了。`
      :(win?`管理层注意到了这场保级战 —— 承诺的第 ${goal.target} 名还没兑现，但至少方向是对的。`:'');
    return lose?'降级区的这场失利被摆上了管理层的桌面 —— 他们没说话，但更衣室外面已经有人在问。':'';
  }
  if(km.kind==='title'||km.kind==='promo'){
    if(goal) return win
      ?`这场硬仗让管理层对后半程的承诺（第 ${goal.target} 名）多了几分底气 —— 他们记着这一场。`
      :(lose?`管理层原本指望这种比赛能帮你们爬到第 ${goal.target} 名 —— 现在这笔账更难算了。`:'');
    return '';
  }
  if(km.kind==='cup'){
    if(res.champion) return listed
      ?'奖杯摆进了陈列室 —— 挂牌的事没人再提，母队开始重新算你的价值。'
      :'管理层把这座奖杯写进了赛季汇报 —— 这是他们能拿去跟球迷交代的东西。';
    return '';
  }
  if(km.kind==='derby'){
    return win?'赢下德比让管理层在球迷面前好过了一周 —— 这种比赛的分量，他们比谁都清楚。':'';
  }
  return '';
}
/* 关键战判定采样（**结算前**调用，四条路径共用）。
   ------------------------------------------------------------
   为什么要有这个包装：keyMatchOf 读的是 viewRound+1，而**所有**
   settleMatchWith 调用点都在 viewRound++ 之后（ui.js 的 beforeunload /
   returnToMenu / playMatch(auto) / closeMatchLayer），事后再问判定
   拿到的是下一周。所以在自增前采一次，把轮次一起锁进对象里 ——
   与 pendingSettle 锁 double/weekNo 是同一条纪律。
   判定本身仍然只有一份（keyMatchOf），这里不复制任何条件。 */
function keyMatchSample(g){
  const gg=g||G;
  const km=keyMatchOf(gg);
  if(!km) return null;
  km.round=(typeof viewRound==='number'?viewRound:((gg&&gg.viewRound)||0))+1;
  return km;
}
/* 关键战后果入账（判定同源 keyMatchOf；结果按最终胜负，杯赛看点球/夺冠）。
   ------------------------------------------------------------
   **km 必传**：调用方必须在推进 viewRound / 杯赛 roundIdx **之前**
   用 keyMatchSample 采好判定再传进来。这里刻意**不做**「省略就现采」
   的兜底 —— 所有结算调用点都在自增之后，现采拿到的是下一周的判定，
   那正是本批要防的错账（宁可不出新闻，也不出一条贴错轮次的新闻）。
   写入语义：走 pushEvent（eventsLog 容量封顶 200），type='keyMatch'。
   幂等：同一赛季同一轮同一条新闻不重复写（转播层与结算路径可能
   各调一次，不能出现两条一模一样的大事记）。
   零 RNG：全程只读联赛名次与既有管理层状态，不掷一次骰。
   返回 {kind,label,text,board} 供 UI 即时展示；无关键战 → null。 */
function settleKeyMatch(g,res,km){
  const gg=g||G;
  if(!gg||!res||!km||!km.kind) return null;
  const kk=km;
  const round=(typeof kk.round==='number')?kk.round:viewRound+1;
  const text=keyMatchNewsText({kind:kk.kind,win:!!res.win,draw:!!res.draw,champion:!!res.champion});
  if(!text) return null;
  /* 频率封顶：每季最多 KEY_NEWS_CAP 条（防极端画像刷屏） */
  const log=Array.isArray(gg.eventsLog)?gg.eventsLog:[];
  const cnt=log.filter(e=>e&&e.type==='keyMatch'&&e.season===gg.season).length;
  if(cnt>=KEY_NEWS_CAP) return null;
  /* 幂等：同季同轮同文案不重复入账 */
  if(log.some(e=>e&&e.type==='keyMatch'&&e.season===gg.season&&e.round===round&&e.text===text)) return null;
  pushEvent(gg,{type:'keyMatch',season:gg.season,round,text});
  const board=keyMatchBoardLine(gg,kk,res);
  if(board) pushEvent(gg,{type:'board',season:gg.season,round,text:board});
  return {kind:kk.kind,label:kk.label,text,board};
}

function newGame(name, pos, originId, traitId, fieldRoleId, spTaskId, seed, narrative){
  /* 先建随机流：开档的所有随机（属性/球队/潜力）都从这条流里出，
     同一个 seed 开档结果完全一致（回归测试与「重开同一档」靠它）。
     不传 seed 时用时间戳，正常玩家每次开档仍然不同。 */
  const s0=((typeof seed==='number'?seed:Date.now())>>>0)||1;
  G={ seed:s0, rngState:s0 };
  const position=pos&&ATTRS_BY_POS[pos]?pos:pick(POSITIONS);
  const origin=ORIGIN_OPTIONS.find(o=>o.id===originId)||ORIGIN_OPTIONS[0];
  const attr={}, xp={};
  ATTRS_BY_POS[position].forEach(k=>{ xp[k]=0; });

  /* 按出身目标 CA 与位置权重生成属性（权重 = 位置基准 × 角色偏置） */
  const fieldRole=(ROLES_BY_POS[position]||[]).find(r=>r.id===fieldRoleId)||null;
  const genAttr=genAttrByCA({position,origin:origin.id,trait:traitId||null,fieldRoleId:fieldRole?fieldRole.id:null});
  ATTRS_BY_POS[position].forEach(k=>{ attr[k]=genAttr[k]; });

  /* 1202.6：租借逻辑整体移除，不再有「青训母队」设定 */

  G={
    seed:G.seed, rngState:G.rngState,   /* 开档随机流（见函数头），随存档保存 */
    name: name||pick(FIRST_NAMES)+pick(GIVEN_NAMES),
    position,
    fieldRoleId:fieldRole?fieldRole.id:null,   /* 场上角色（开档选定、固定） */
    spTask:(SETPIECE_TASKS.find(t=>t.id===spTaskId)||SETPIECE_TASKS[0]).id,  /* 定位球任务（1202.6：无「不参与」，默认主罚手） */
    duty:origin.name,               /* duty 字段改存出身名（兼容存档展示） */
    origin:origin.id,
    trait:traitId||null,
    /* 1202.6 身份年龄：天才 17 / 豪门弃子 20 / 中流砥柱 24 */
    age:origin.id==='hometown'?24:origin.id==='genius'?17:20,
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
    /* 1203.19：队徽身份键 —— 出身队的 <tier>-<idx>，终身不变。
       随队升降级后 clubIdx 会重随机，但徽跟着身份走（与 clubName 同理）。
       在下方 clubIdx 随机完成后锁定。 */
    clubCrestKey:null,
    /* 1202.6 起点：中流砥柱=英冠中游 / 豪门弃子=英甲 / 天才=全国联赛。
       1204.8b 起始定位分化：核心 / 常规先发 / 有用一员（见下方 roleId）。 */
    ...(origin.id==='hometown'?{clubIdx:ri(6,13)}
      :origin.id==='youth'?{clubIdx:ri(4,15)}
      :{clubIdx:ri(10,19)}),
    contractYears:2,
    /* 1204.8 起步合同：按出身起点级别给低薪（该级顶薪的 20%~30%）。
       青年队合同就是这样 —— 能力再高，薪水也要等下一次谈判才涨。 */
    salary:START_PAY[origin.tier]||START_PAY[4],
    marketValue:60,
    roleId:null, rolePrev:null,
    /* 运行时字段显式初始化：旧版漏了这些，靠各处 ||[] 兜底。
       其中 transferHistory 缺失会让「一人一城」成就（Array.isArray 判定）永不解锁 */
    lowStreakLog:[], transferHistory:[],
    roleChangeCd:0, roleTalk:null,
    lastTransferNews:null,   /* 1202.5：本休赛期的转会/续约/租借新闻（无变动=null） */
    /* 1204.2 主动示好：每休赛期 3 次机会；approachLog 记录已示好的球队与结果
       （同一休赛期不能重复示好同一家；兴趣值掷骰只在这里消耗一次 RNG） */
    approachesLeft:3, approachLog:[],
    /* 1204.4 话语权：薪资=更衣室地位。tenureSeasons 连续留队季数（转会清零），
       demandLeft 每休赛期 1 次要求机会，demandTried 本季已尝试过的要求种类，
       clubBoost 补强累计班底点数，tacticsTilt 本季战术倾斜，facilityTier 设施等级 */
    tenureSeasons:0, demandLeft:2, demandTried:[], demandLog:[],
    clubBoost:0, tacticsTilt:false, facilityTier:0, medicalTier:0, marketSalary:0,
    camMode:'full',
    /* 1204.7 叙事风格：stable/drama/brutal。
       1205.1 起三档全部实装（brutal 的五个压力参数已接到真实计算点）。
       非法值一律回落 stable —— 存档被手改也不会开出没有的玩法。 */
    narrative:(NARRATIVE[narrative]&&NARRATIVE[narrative].enabled)?narrative:NARRATIVE_DEFAULT,
    /* 1205.0 P2：班底漂移偏移量（20 池位）/ 球员伤病状态 / 每季伤病预算 /
       冬窗已办标记 / 本季冬窗转会轮次。stable 档前三项恒为空/0。 */
    squadShift:new Array(20).fill(0),
    playerInjury:null, injuryBudgetPlayer:PLAYER_INJURY_BUDGET, injuryNews:null,
    winterUsed:false, midSeasonTransfer:0,
    /* 1205.1 P3：教练实体 / 管理层约谈与目标 / 挂牌 / 队长袖标 / 待提示消息。
       stable 档全部恒空 —— 下方 ensureCoach 会按 coachSystem 决定是否掷教练。 */
    coach:null, boardTalk:null, boardGoal:null, boardTalkDone:false,
    boardListed:false, captain:null, pendingCoachNews:[],
    boardLegend:false,   /* 1205.18 C4a：传奇压力标记（lockBoardExpect 每季重算） */
    simPlan:null,            /* 模拟赛季策略（null=未启用；弹窗确认后写入） */
    idleWeeks:0,    seasonStats:{apps:0,minutes:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0,cupApps:0,cupGoals:0,cupAssists:0,gradeMulAcc:0},
    careerStats:{apps:0,goals:0,assists:0,cleanSheets:0,motm:0,ratings:[],seasons:0},
    /* 1203.13：休赛期「上赛季回顾」的逐场累计（赛季结算时快照进 history） */
    seasonCleanSheets:0, seasonBest:null,
    trophies:[],
    /* 1205.0b：个人荣誉档案（射手王 / 助攻王逐季记录，只记夺魁的） */
    awards:[],
    /* 1203 Phase C：杯赛（initCups 在联赛建立后填充） */
    cups:null, cupLog:[], cupHistory:{}, cupDoublePending:false,
    achievements:{},
    eventsLog:[],
    /* 1205.8 N5：成熟期突破已用次数（中流砥柱专属，上限 MATURITY_BREAK_MAX）。
       其余出身恒 0 —— maturityBreakEligible 第一道就按 origin 拦掉。 */
    maturityBreaks:0,
    /* 1205.11 P3：首季「申请加练」记录（独立载体，绝不写 demandLog ——
       共用会触发 demandMadeThisWindow，把首季转会路线整条封死）。
       生效与否由 drillActive 现算（上一季谈成 → 本季生效），不存长效标记。 */
    drillLog:[],
    history:[],
    retired:false,
    offers:[],
    matchLog:[],
    trainDays:3,
    trainLine:'tech',
    trainNature:'basic',
    trainStreak:{line:null,n:0},   /* 1203 训练适应度：同线连续周数 */
    trainPlan:null,        /* 已确认的训练安排（继续时执行） */
    planRound:-1,          /* 已确认到第几轮 */
    month:null,            /* 月度统计（每 4 轮结算一次） */
    seasonLog:null,        /* 整季成长累计（赛季成长报告用，见 initSeasonLog） */
    pendingReport:null,    /* 待展示的月报 */
    saveSlot:null,
    league:null,
    roundTrained:-1,
    /* 1203.11：社区盾（揭幕战）是否已踢。它在联赛第 1 轮之前，
       此时 viewRound 仍是 0，不能靠 viewRound 区分揭幕周与首轮。 */
    shieldDone:false
  };
  /* 潜力（PA）：换算成「单属性上限」（PA/15，封顶 20）。
     1204.8d 整体下调（用户：「PA 给的太高，5★ 的数据没问题，但后面
     CA 还持续上涨，练到平均 19 的怪物时数据夸张得不行」）。
       · 天才 17~18（旧 18~20）：天花板 255~270，单属性上限 17~18
       · 其余 16~18（旧 17~19）：天花板 240~270，单属性上限 16~18
     为什么是这一档 —— 用**真实模拟路径**（simTrainDays 反解满血天数 +
     杯赛按定位出场 + matchGrowth 比赛成长，6 seed × 18 季）量出来的：
       旧值：天才峰值 CA 250（高 PA 种子 263~265）、全属性均 16.47、
             峰值季 50.5 球（最高 64 球），而且 CA 一直涨到 31 岁。
       新值：天才峰值 CA 232、全属性均 15.35、峰值季 40.7 球，
             峰值年龄回到 26 岁，之后平台期只挪点不造点。
     坐标对齐：caStars(230,1)=5★ —— 英超 5★ 门槛就是 CA 230，
     balance-audit 的「5★ 前锋 ≤40 球」护栏也正好落在这里。
     旧值让天才冲到 5★ 之后还能再涨 20~35 CA，那一段没有任何星级
     回报，纯粹把产量推成怪物。现在「练到联赛顶级」这条路仍在
     （26 岁摸到英超 5★），但终点就是 5★，不再无限膨胀。
     突破通道（专精磨到 20）机制保留：cap 17~18 之上每级 potMul
     衰减到 0.05，等于事实冻结 —— 20 级仍是传说，不是日常。 */
  const ca=calcCA(G);
  /* 潜力上限不按出身压：家乡球员的瓶颈是「20 岁开局 + 3 个赛季窗口」，
     不是天花板低——给他留一条「少打比赛、多训练」的追分路线。
     1204.8d：其余出身只降一档（17~19 → 16~18），保住「中流砥柱扛进球、
     豪门弃子重新证明自己」的爽感 —— 实测这两条路本来就不产怪物
     （全属性均 14.1 / 15.6），降两档会白白砍掉它们的英超上限。 */
  const capBase=origin.id==='genius'?ri(17,18):ri(16,18);
  G.potential=clamp(capBase*15,Math.round(ca/15)*15+30,CA_CEIL);
  /* 1204.8b 开档定位与起始 CA 匹配（不再三身份统一常规先发）：
     · 天才 CA92~96 ≈ 本级 2★ —— 少年还没长开，从「有用一员」替补打起，
       连续 3 场 ≥6.5 自动升先发（首季就参与升降，低级别高分该有奖励）。
     · 中流砥柱 英冠 3.5★ 即战核心 —— 球队围绕他建队，直接「核心球员」。
     · 豪门弃子 英甲 3.5★ —— 维持「常规先发」，重新证明自己。 */
  G.roleId=origin.id==='genius'?'squad':origin.id==='hometown'?'key':'starter';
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
  /* 1203.19：队徽身份键在出身队确立时锁定，终身不变 */
  G.clubCrestKey=G.clubCrestKey||(G.clubTier+'-'+G.clubIdx);
  /* 建立本赛季联赛（20 队 × 38 轮），并初始化玩家所属球队 */
  G.league=createLeague(G.clubTier, G.clubIdx, null, calcCA(G), false, G.clubName, G.clubCrestKey,
    0, null, narrativeCfg(G).tierGapMul||1);
  if(G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].name=G.clubName;
  /* 1205.1 P3：开档掷一位教练（仅 drama/brutal）。
     必须放在联赛建立**之后**：ensureCoach 内部不读联赛，但开档随机流的
     顺序要稳定 —— stable 档这里一次 rnd() 都不消耗，逐比特基线不变。 */
  ensureCoach(G);
  /* 1205.2：首季伤病配额掷骰（drama 0/1/2，brutal 仍 BUDGET×mul=2.8）。
     newGame 字段初始化时 narrative 尚未确定，只能先写基准 2；
     这里 narrative 已定，按档重置一次。
     stable 走 resetInjuryQuota 的 injuryEvents:false 分支 → 清零、零 RNG，
     逐比特基线不变（旧版这里写 2，但 stable 从不读它，等价）。 */
  resetInjuryQuota(G);
  /* 1203 Phase C：建立本赛季杯赛签表（必须在联赛之后 —— 签表要读联赛表里
     玩家那一队的真实攻防，含「玩家存在感」加成）。
     首季没有上季数据，社区盾按联赛 CA 榜首/次席近似，玩家通常无资格。 */
  initCups(G);
  initMonth();
  initSeasonLog();
  /* 1205.0 P2c：新档轮次指针显式归零 —— marketWindow 读 G.viewRound
     判定夏窗/冬窗，不能让上一档的残值把新档误判成赛季中段。 */
  G.viewRound=0;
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
/* 单属性上限：由 PA 换算（PA = 上限属性值 × 15）。
   v1134：上限从 19 放开到 20 —— 单项可以练满（机制保留）。
   1204.8d：开档 PA 整体下调后（天才 255~270 / 其余 240~270，见 newGame），
   实际 cap 落在 16~18。20 级仍是「突破通道」的传说终点：
   cap 之上每级 potMul 衰减到 0.05，物理上几乎冻结 ——
   这正是用户要的「5★ 数据没问题，但别再往平均 19 的怪物涨」。
   函数本身不动（clamp 6~20）：老档 PA 300 的存档读进来仍是 cap 20，
   兼容不破坏；新档不会再拿到 300。 */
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
       1204.8d 开档 PA 下调后（天才 255~270 / 其余 240~270，cap 16~18），
       这条通道的实际意义变成「传说」而不是「日常」：
       cap 18 的球员要磨到 20 得连越两级（0.22 → 0.12），
       实测 18 季真实模拟里没有任何一项摸到 19。
       老档 PA 300（cap 20）读进来仍走 -1 窗口，兼容不变。 */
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
  /* 整季累计：与月报同一笔账，但整季不清零（赛季成长报告用） */
  if(G.seasonLog && src){
    const bucket=src==='match'?'xpByMatch':'xpByTrain';
    G.seasonLog[bucket]=(G.seasonLog[bucket]||0)+amount;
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

/* ---------- 训练适应度：1203.5 已移除 ----------
   旧机制：连续练同线效率 ×0.88^(周数-1)，下限 0.55，换线重置。
   移除原因（玩家反馈）：衰减让「补短板」越补越慢，模拟赛季尤其难受 ——
   想练的那条线恰恰是弱线，练几周就被打到 0.55，等于惩罚正确的决策。
   「三线轮转」本来就该由角色权重（trainLineEff）和潜力墙自然引导，
   不需要再叠一层时间惩罚。
   函数保留为恒等 1，旧存档的 trainStreak 字段不再参与任何计算，
   UI 也不再显示适应度条。 */
function trainAdaptMul(line){ return 1; }
/* 连续计数只为兼容旧存档保留写入，不影响收益 */
function advanceTrainStreak(line,days){
  if(!G) return;
  if(days<=0){ G.trainStreak={line:null,n:0}; return; }
  const st=G.trainStreak;
  if(st&&st.line===line) G.trainStreak={line,n:(st.n||0)+1};
  else G.trainStreak={line,n:1};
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

/* 1203.11：本周训练是否已入账。
   ------------------------------------------------------------
   揭幕周（社区盾）与联赛第 1 周的 viewRound **都是 0**，光比
   roundTrained===viewRound 会把「揭幕周练过了」误判成「第 1 周也练过了」：
   揭幕战踢完进第 1 周时 doTraining 直接返回「本周已经安排过训练」，
   玩家这一周既不能练、体能也不再写账。

   所以按 weekFitPlan.shield 分流：
     · 现在停在揭幕周 → 只有「揭幕周那份计划」才算练过；
     · 现在已在联赛周 → 「揭幕周那份计划」不算数，第 1 周要重新练。
   plan 缺失（旧档/未训练）时退回旧的 roundTrained 口径。 */
function weekTrained(g){
  const gg=g||G;
  if(!gg) return false;
  const p=gg.weekFitPlan;
  if(p&&typeof p.round==='number'&&p.round===viewRound){
    return !!p.shield===shieldPending(gg);
  }
  return gg.roundTrained===viewRound && !shieldPending(gg);
}

/* 逐日推进体能账本（weekFitnessPreview 与杯赛后恢复共用）
   ------------------------------------------------------------
   从 from 出发，按真实周日历一天一天走：训练日回血+消耗、恢复日纯回血、
   杯赛日扣满场消耗；走到 stopAt 指定的检查点就停（检查点取「这一天发生
   之前」的值 —— 比赛消耗由比赛自己扣，不能在这里预算两遍）。
   startDay：从哪一天开始走（杯赛后的恢复从周四起，周一二已经结过）。
   trainIdx 的起点要把 startDay 之前的训练日数算进去，否则周五那天的
   「第几个训练日」会从 1 重新数，额外消耗被低估。 */
function weekFitWalk(g,module,days,dbl,from,startDay,stopAt,forceShield){
  const max=fitMax(g);
  const cal=weekCalendar(g,days,dbl,forceShield);
  const costMul=weekTrainCostMul(g);
  /* 1203.11：揭幕周（社区盾）也有一场比赛要扣体能，虽然它不是双赛周。
     旧版 cupCost 只看 dbl，揭幕周会白踢一场不掉血。 */
  const cupCost=(dbl||cal.shield)?matchCostPt(g.clubTier,g):0;
  const sd=startDay||0;
  let fit=from, rec=0, spend=0;
  let trainIdx=cal.filter(x=>x.kind==='train'&&x.day<sd).length;
  let atCup=from, atLeague=from, stopped=from, hit=false;
  const ledger=[];
  for(let i=0;i<cal.length;i++){
    const day=cal[i];
    if(day.day<sd) continue;
    if(day.kind==='cup'){ atCup=fit; if(stopAt==='cup'){ stopped=fit; hit=true; break; } }
    if(day.kind==='league'){ atLeague=fit; if(stopAt==='league'){ stopped=fit; hit=true; break; } }
    const f0=fit;
    let gain=0, cost=0;
    if(day.kind==='train'){
      trainIdx++;
      gain=max*fitRecoverTrain(g)/100;
      cost=max*(module.cost*TRAIN_COST_MUL+FIT_TRAIN_DAY_EXTRA*trainIdx)*costMul/100;
    }else if(day.kind==='rest'||day.kind==='off'){
      gain=max*fitRecoverRest(g)/100;
    }else if(day.kind==='cup'){
      cost=cupCost;
    }
    rec+=gain; spend+=cost;
    fit=clamp(fit+gain-cost,0,max);
    ledger.push({day:day.day,kind:day.kind,from:Math.round(f0),
      gain:Math.round(gain),cost:Math.round(cost),to:Math.round(fit)});
  }
  if(!hit) stopped=fit;
  /* atCup/atLeague 只在走到那一天时才被赋值；提前停在检查点时
     另一个仍是初值 from —— 调用方按 stopAt 取对应字段，不会误读。 */
  return {fit:stopped,endFit:fit,rec,spend,ledger,atCup,atLeague,cal,max,costMul,cupCost,hit};
}

/* 本周体能收支（训练结算与面板预览共用同一套公式）
   ------------------------------------------------------------
   1203.10：**按日计算**，不再 lump-sum。

   旧版的两个毛病（玩家原话：「训练的体能要按日计算，看一下现在是不是
   在杯赛和联赛之前分别计算的」）：
     ① weekFitnessPreview 把整周的训练恢复 + 休息恢复一次性加总
        （restDays = WEEK_DAYS − d），训练日/休息日的先后顺序完全不影响结果；
     ② 确实分两段各算各的：doTraining 一次性写「周末值」，杯赛结算后
        cupLeagueRecovery 再补 2 天 —— 于是双赛周的杯赛消耗被算在
        「已经休息完」的体能上，顺序是错的。

   新版走真实周日历（weekCalendar），逐日推进、每天钳制在 [0,max]：
     · 训练日：+FIT_RECOVER_TRAIN，−(cost + FIT_TRAIN_DAY_EXTRA×第几个训练日)
     · 恢复日：+FIT_RECOVER_REST
     · 杯赛日（周三）：−matchCostPt（满场消耗，含位置系数）
     · 联赛日（周六）：不动 —— 联赛消耗由 simMatch 逐分钟扣，这里不预算
     · 周日休息：不动 —— 赛后恢复，由 applyWeekResult 入账

   三个检查点（opts.stopAt）对应三个真实结算时刻：
     'cup'    → 周三杯赛开场前（doTraining 在双赛周写到这里）
     'league' → 周六联赛开场前（普通周 doTraining / 杯赛后 prepareMatchFitness）
     'sunday' → 整周走完（模拟反解用，含周日休息）
   默认 'league'：面板「预期体能」显示的就是联赛开场那一刻。

   预览与结算必须用同一套公式，否则面板显示一个数、实际扣另一个数。 */
function weekFitnessPreview(module, days, opts){
  opts=opts||{};
  const gg=opts.g||G;
  if(!gg||!module) return null;
  /* 可选天数 1~5；双赛周自动压到 3（currentTrainCap）。
     预览与结算共用同一钳制，面板显示与实际扣血必须一致。 */
  const dbl=(typeof opts.double==='boolean')?opts.double:isDoubleWeekNow(gg);
  const cap=dbl?CUP_WEEK_TRAIN_CAP:TRAIN_DAYS_MAX;
  const d=clamp(Math.round(typeof days==='number'?days:TRAIN_DAYS_DEFAULT),TRAIN_DAYS_MIN,cap);
  const max=fitMax(gg);
  const before=(typeof opts.from==='number')?opts.from:gg.fitness;
  const stopAt=opts.stopAt||'league';
  const w=weekFitWalk(gg,module,d,dbl,before,opts.startDay||0,stopAt,opts.shield);
  /* 没走到检查点（如 startDay 已在联赛日之后）→ 用走到末尾的值兜底 */
  const after=w.hit?w.fit:w.endFit;
  /* 兼容旧字段：restDays = 日历里真正的恢复日数（不含周日赛后休息） */
  const restDays=w.cal.filter(x=>x.kind==='rest').length;
  return {
    days:d, restDays, max, costMul:w.costMul, double:dbl, stopAt,
    rec:Math.round(w.rec), spend:Math.round(w.spend),
    before, after,
    beforePct:Math.round(before/max*100), afterPct:Math.round(after/max*100),
    atCup:w.atCup, atCupPct:Math.round(w.atCup/max*100),
    atLeague:w.atLeague, atLeaguePct:Math.round(w.atLeague/max*100),
    afterSunday:w.endFit, afterSundayPct:Math.round(w.endFit/max*100),
    cupCost:Math.round(w.cupCost),
    overflow:0,
    ledger:w.ledger,
    /* 训练日净变化（第 1 天）：正=训练也回血，负=训练在掉血 */
    netPerDay:Math.round(max*fitRecoverTrain(gg)/100-max*(module.cost*TRAIN_COST_MUL+FIT_TRAIN_DAY_EXTRA)*w.costMul/100)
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
  /* 1203.11：用 weekTrained 而不是裸比 roundTrained ——
     揭幕周与联赛第 1 周的 viewRound 都是 0，裸比会让第 1 周练不了。 */
  if(weekTrained(G)) return {msg:'本周已经安排过训练了，先出战比赛或结束赛季吧。',ok:false};

  const module=findTrainModule(lineId,natureId);
  if(!module) return {msg:'训练安排无效。',ok:false};

  /* 1203.9：双赛周训练上限自动缩到 3 天（恢复日排在杯赛后），
     普通周 1~5 天。预览与结算同一钳制。 */
  const dbl=isDoubleWeekNow(G);
  /* 1203.11：揭幕周（社区盾）只有一场比赛，排在周六，没有联赛。
     训练上限照常 5 天（不是双赛周），体能写到周六揭幕战开场前。 */
  const shield=shieldPending(G);
  days=clamp(Math.round(typeof days==='number'?days:TRAIN_DAYS_DEFAULT),TRAIN_DAYS_MIN,dbl?CUP_WEEK_TRAIN_CAP:TRAIN_DAYS_MAX);
  /* 1203.10：按日推进，写到「下一场比赛开场前」为止 ——
     双赛周停在周三杯赛（周四/周五的恢复由 cupLeagueRecovery 接着走），
     揭幕周停在周六社区盾，普通周停在周六联赛。不再一次性写整周末值。 */
  const prev=weekFitnessPreview(module,days,{double:dbl,shield,stopAt:(dbl||shield)?'cup':'league'});
  const before=prev.before;
  /* 1205.4 M2：低体能训练折扣 —— 周均训练日开场体能 <60% 时经验打折
     （≥60% 恒 1，健康路径逐比特不变）。只折经验供给，体能账本不动。 */
  const fitMul=trainFitMul(prev,G);
  G.fitness=prev.after;
  /* 记下本周日历口径，杯赛后的恢复要沿用同一份训练安排 */
  G.weekFitPlan={round:viewRound,days,line:module.line,nature:module.nature,double:dbl,shield};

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
    /* 1205.13 U3 死代码清理：训练适应度已于 1203.5 移除
       （trainAdaptMul 恒返回 1），这里的 adapt 乘数与下方
       「if(adapt<1)」提示分支都是永不生效的死代码，一并清掉。
       trainAdaptMul **函数保留** —— tools/regression.js 与
       tools/p0b-12054.js 仍在调用它做恒等性断言。
       清理前已确认恒 1，逐比特零影响。 */
    /* U22 均衡加成：青年期打基础（全线均摊）额外 ×1.15。
       22 岁前均衡是最高效的选择；23 岁起专项/专精接管。 */
    const youthBasic=(module.nature==='basic'&&G.age<=TRAIN_YOUTH_BASIC_AGE)?TRAIN_YOUTH_BASIC_MUL:1;
    /* 每项属性拿到相同的经验量：成长速度不因位置权重而失衡，
       CA 的提升则自然按权重体现（高权重属性涨 1 级 = 更多 CA）。 */
    /* 成长期（≤26）：经验供给 = 天数 × 性质 × 学习 × 线效率 × 年龄。
       平台期（27~30）：ageFactor=0，base=0，不产生净成长 ——
       训练的意义变成下面的「重分配」（挪点不造点）。 */
    /* 1205.11 P3：首季「申请加练」谈成 → 下一季经验供给 ×DRILL_XP_MUL。
       全引擎唯一作用点。未谈成 / 非生效季恒 1，逐比特 = 基线。
       只乘经验供给，体能账本 / 重分配 / 衰退概率 / 溢出率全部不动，零 RNG。 */
    const base=TRAIN_DAY_XP*mul*module.xp*lm*eff*youthBasic*Math.max(0,ageFactor(G.age))*fitMul*drillXpMul(G);
    /* 只练选中的属性：均衡=全线，专项=2 项，专精=1 项。
       每个属性拿到同样的经验量，所以「练得少 = 每项涨得快」。 */
    /* 1203.5：两种性质都能小幅突破潜力上限（幅度相同）。
       旧版只有专精能突破，专精删除后这条能力一并保留给均衡/专项，
       「练出绝活」的爽感不丢，潜力墙仍是软约束。 */
    const breakthrough=TRAIN_BREAKTHROUGH;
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
    /* 巅峰平台期（27~30，1203）：训练不产生净成长，只能「重分配」——
       把同线低权重属性的点数挪到重点属性上。
       1203.5：专精删除后只剩两档 —— 专项 50%（更集中，挪得更狠）、
       均衡 25%（更稳，适合保住形状）。
       上限仍是真实潜力上限——重分配是「挪点」，不是「造点」。
       这是平台期的核心玩法：CA 总量不变，但形状可以越磨越锋利。 */
    if(isRespecAge(G.age) && target.length){
      const cap=paAttrCap();
      const pRespec=module.nature==='focus'?RESPEC_P_FOCUS:RESPEC_P_BASIC;
      const donor=all.filter(k=>target.indexOf(k)<0 && G.attr[k]>3)
        .sort((a,b)=>(G.attr[a]-G.attr[b]))[0];
      const tk=target[0];
      if(donor && G.attr[tk]<cap && rnd()<pRespec){
        G.attr[donor]=Math.max(1,G.attr[donor]-1);
        G.attr[tk]=Math.min(cap,G.attr[tk]+1);
        respec=true;
        ups.push({k:tk,level:G.attr[tk],respec:true,respecFrom:donor});
      }
    }
    /* 年龄下滑（1203 五阶段）：31 岁起自然退化。
       衰退顺序现实化：身体线（速度/耐力/弹跳）先掉且概率最高，
       技术线次之，精神线（决断/站位）最抗老 —— 老将靠意识仍能踢。
       1203.4：衰退概率吃年龄曲线 —— 31~33 缓慢（×0.12~0.20），
       34+ 加速（×0.35~0.55）。旧版固定 0.25 导致 32 岁和 35 岁掉得一样快，
       不符合「34~38 快速衰退」的设计。

       1205.9 N2 更正（原注释写「与训练无关，训练只能延缓」—— 与实测相反）：
       这段就在 doTraining 内部，**每训练周判定一次**，一季约 38 周。
       而 31+ 的训练供给为 0（ageFactor<0 → base=0，上面已 return 掉涨点），
       所以这条衰退对老将是**纯惩罚**：练得越多掉得越快。
       保 RNG 判别（_probe-n2b-12059）：关掉本段后 31→34 CA 落差
       30.8 → 2.8、34 岁进球 9.3 → 30.0；季末强制衰退只贡献 ~2.8。
       「31+ 完全不训练」对照落差 2.8 / 34 岁 31.0 球 —— 不练反而不掉。
       因此本段是 31+ 衰退的**主通道（91%）**，不是季末 ri(1,2)。
       系数从硬编码 1.1 提取为 DECAY_AGE_K=0.45（定标与连锁代价见 data.js）。
       语义仍成立：医疗中心（decayMul）确实只能**减缓**、不能阻止衰退。 */
    const af=ageFactor(G.age);
    /* 1204.7：医疗中心让衰退期的属性流失慢 15%（设施满级后的续投入口）。
       只改概率、不改一次掉几点 —— 老将仍然会老，只是老得慢一点。 */
    const decayMul=(G.medicalTier||0)>0?MEDICAL_DECAY_MUL:1;
    if(af<0 && rnd()<Math.min(0.6,-af*DECAY_AGE_K)*decayMul){
      const keys=ATTRS_BY_POS[G.position]||[];
      const byLine=l=>keys.filter(k=>ATTR_DOMAIN[k]===l&&G.attr[k]>1);
      const body=byLine('body'), tech=byLine('tech'), mind=byLine('mind');
      const pool=body.length&&rnd()<0.6?body:(tech.length&&rnd()<0.7?tech:(mind.length?mind:keys.filter(k=>G.attr[k]>1)));
      if(pool.length){ const k=pick(pool); G.attr[k]--; }
    }
  }
  G.trainDays=days;
  G.trainLine=module.line;
  G.trainNature=module.nature;
  G.roundTrained=viewRound;
  advanceTrainStreak(module.line,days);

  let msg=`${module.name} · 训练 ${days} 天 / 休息 ${prev.restDays} 天`;
  if(days>0 && isRespecAge(G.age)){
    msg+=`：体能 ${prev.beforePct}% → ${prev.afterPct}%。巅峰期训练不再涨点，只能把状态磨向关键属性。`;
  }else if(days>0){
    msg+=`：体能 ${prev.beforePct}% → ${prev.afterPct}%（恢复 +${prev.rec}、消耗 −${prev.spend}），成长 ×${fmt1(mul)}，学习 ×${fmt1(lm)}。`;
    /* 1205.13 U3：原「if(adapt<1) 适应度 ×…」死分支已删（适应度恒 1） */
    /* 1205.4 M2：折扣生效时披露（可解释性）—— 玩家必须知道为什么
       这周练得少，否则「养生 vs 苦练」的权衡是黑箱。 */
    if(fitMul<1) msg+=` 体能不足，训练收益 ×${fitMul.toFixed(2)}（周均体能低于 ${FIT_TRAIN_FRESH_PCT}%，休息几天再练更划算）。`;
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
/* 显示「我的球队」唯一入口：固定身份名 G.clubName 优先。
   根因（1202.4 修复）：随队升降级后 clubIdx 会重新随机（升班马落 14~19、
   降级队落 0~5），但球队身份名不变（韦尔德斯通升级后还是韦尔德斯通）。
   主窗口若直接 clubName(tier,idx) 查静态池，拿到的是新级别里那个随机
   索引对应的队（切尔滕纳姆），与积分榜（已覆盖为 clubName）对不上。
   所有「我的队」展示一律走本函数；查对手/报价目标队仍用 clubName(tier,idx)。 */
function myClubName(g){
  const gg=g||G;
  if(!gg) return '—';
  return gg.clubName||clubName(gg.clubTier,gg.clubIdx);
}

/* 赛程直接取联赛日程：每轮对手与主客场都由赛程表决定（20 队 = 38 轮） */
function genFixture(G_){
  /* 兜底建表也要带上本季班底偏移与补强，否则「先 genFixture 后 refresh」
     的路径会拿到一张没有漂移的联赛（drama 档同档不同结果）。 */
  if(!G_.league){
    G_.league=createLeague(G_.clubTier, G_.clubIdx, null, calcCA(G_), false, G_.clubName, G_.clubCrestKey, G_.clubBoost||0, G_.squadShift||null, narrativeCfg(G_).tierGapMul||1);
    applyClubBoost(G_);
  }
  const L=G_.league;
  /* 1205.1 P3：赛季开起点锁定董事会预期名次（幂等，整季不变）。
     这里是四条路径（手动/自动/模拟/收官）共用的赛季入口，
     比 applyWeekResult 更早 —— 那时集团洗牌已生效，锁下来就是错标尺。
     stable 档 lockBoardExpect 只写两个数字字段，零 RNG。 */
  lockBoardExpect(G_);
  const rounds=[];
  for(let r=0;r<L.schedule.length;r++){
    const pm=leaguePlayerMatch(L, r);
    if(!pm) break;
    rounds.push({ opp:L.teams[pm.oppIdx].name, home:pm.home, oppIdx:pm.oppIdx });
  }
  return rounds;
}

/* 满场 90 分钟的体能消耗（点数 = 联赛基准 × 位置系数，与耐力无关） */
function matchFullCost(){ return matchCostPt(G.clubTier,G); }

/* 比赛开场前的体能结算（1203.10：按日走，与周日历同一套账）
   ------------------------------------------------------------
   三种情况：
     ① 本周已训练（roundTrained===viewRound）：doTraining 已把体能写到
        「下一场比赛开场前」（双赛周=周三杯赛 / 普通周=周六联赛），不动。
     ② 本周杯赛已结算（cupRecoveredRound===viewRound）：cupLeagueRecovery
        已按真实日历走完周四→周六，不动（否则重复计恢复）。
     ③ 本周没训练也没杯赛：按真实周日历逐日纯恢复走到周六联赛开场前。
        旧版一次性补 WEEK_DAYS(6) 天，与日历上的 5 个可练日对不上。 */
function prepareMatchFitness(){
  if(!G) return;
  if(weekTrained(G)) return;
  if(G.cupRecoveredRound===viewRound && !shieldPending(G)) return;
  const max=fitMax(G);
  const dbl=isDoubleWeekNow(G);
  /* 1203.11：揭幕周还没踢社区盾时，本周的「比赛」是周六揭幕战，
     不是联赛 —— 但这个函数只在联赛开场前调用，揭幕周已经踢完
     （shieldDone=true），所以这里按普通周走即可。
     显式传 shield=false，避免 weekCalendar 再问一次已失效的状态。 */
  const module=findTrainModule(G.trainLine||'tech',G.trainNature||'basic')
               ||findTrainModule('tech','basic');
  /* 没训练 → 0 个训练日，日历里周一~周五全是恢复日 */
  const w=weekFitWalk(G,module,0,dbl,G.fitness,0,'league',false);
  G.fitness=clamp(w.fit,0,max);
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
     顶级前锋能把「形成机会」这一步也做得更稳。
     1203.23：big 斜率 0.058 → 0.075 只对 5★ 巅峰画像放开（星级门控），
     低星仍走 0.058 —— 世界级球员把大机会做稳的能力是真实差距。 */
  const slope=isBig?0.058+0.017*starGate():0.055;
  /* 1204.6：超均值差值边际递减（knee 4.3 ≈ 定标锚点 4.26）。
     只压「远超联赛」的极端画像，普通处理与定标画像不受影响。 */
  return clamp(0.50+(ab-lm)*slope,0.07,0.96);
}
/* 转化率（射正 → 进球 / 扑救成功）：看具体那几项属性 */
/* 转化率：这里统计的是「已经形成机会的射门」，不是远射乱开火，
   所以基准比现实的总射门转化率（约 11%）要高。
   1203 攻防平衡：基准 0.26 → 0.23，压住「人人 30+ 球」的虚高。
   1203.22 巅峰数据上调：斜率 0.040 → 0.050、封顶 0.50 → 0.62
   （基准 0.20 不动，见函数内注释）。收益集中在「远超联赛均值」的
   巅峰画像：英超 5★ 抢点前锋 19.3 → 23.5 球、评分 6.98 → 7.11，
   3.5★ 只 +11%；中游与低星几乎不动，星级单调性保持。
   防守端评分/贡献不受影响（conversionProb 只用于玩家射门/头球）。 */
function conversionProb(keys_, weights){
  /* 传入权重时按权重算（射门以 finishing 为主），否则等权。
     1203.16：属性不在本位置属性表里（中场/后卫没有 finishing、
     composure）时按 0 计 —— 旧版同样按 0，把 5★ 前腰的射门转化
     压到下限 0.06，一季 0.3 球（现实顶级前腰 8~15 球）。
     现在给缺失属性一个「位置平均水准」兜底：非射手的终结能力
     按联赛均值折算（不是 0 也不是满分），再乘位置折减系数。 */
  const w = weights || null;
  const posAttrs=ATTRS_BY_POS[G.position]||[];
  /* 非射手位置的终结折减：中场 0.85（前腰/全能中场有后插上得分能力，
     现实兰帕德/杰拉德一季 10+ 球；他们的射门多是弧顶远射与后插上，
     质量比射手低但不是零）、边后卫 0.55、后卫 0.45。
     折减乘在最终转化上，低级别碾压局同样受约束。 */
  const POS_FIN={前锋:1.00, 边锋:1.00, 中场:0.85, 边后卫:0.55, 后卫:0.45};
  const finMul=POS_FIN[G.position]!=null?POS_FIN[G.position]:0.6;
  const attrOf=k=>{
    if(posAttrs.indexOf(k)>=0) return G.attr[k]||0;
    /* 缺失属性 = 位置平均水准（联赛均值），不是 0 */
    return leagueMean(k,G.clubTier);
  };
  let v=0, sum=0;
  keys_.forEach((k,i)=>{
    const wt = w ? (w[i]!=null?w[i]:1) : 1;
    v += attrOf(k) * wt;
    sum += wt;
  });
  const mean = sum ? v/sum : 10;
  /* 1203 三次校准：基准 0.20→0.17、斜率 0.026→0.018、封顶 0.44→0.40。
     全 17 画像转化 ≈ 0.33（×good 成功率 ≈0.68 → 每脚 big 射门 ≈22% 进球），
     配合 big 供给与定位球稀释，顶级前锋单季 22~26 球（25 球 = 大杀四方）。
     斜率收窄同时压住低级别放大：英甲中游（13 vs 均值 10.3）转化 ≈0.22，
     不再出现「低级别刷 33 球」；满属性天才的爆发季也被封顶约束在 30 球上下。 */
  /* 1203.5 相对化：基准锚在「本联赛同项均值」而不是固定 8。
     旧式 (mean-8) 只看属性绝对值 —— 全国联赛射术 13 已是碾压级
     （联赛均值 7.2），却和英超射术 13（均值 13.1，刚及格）拿一样的
     转化率 0.206。结果低级别天才被硬压成「7 球赛季」，
     违背「水平远高于联赛就该大杀四方」。
     现在按超出联赛均值的幅度给转化：低级别射手转化更高，
     英超中游射手回到正常水平，跨级别手感差异真实存在。 */
  const lmConv=(function(){
    let v=0,s=0;
    keys_.forEach((k,i)=>{
      const wt=w?(w[i]!=null?w[i]:1):1;
      v+=leagueMean(k,G.clubTier)*wt; s+=wt;
    });
    return s?v/s:8;
  })();
  /* 缺失属性兜底后 mean≈lmConv → 基准 0.20，再乘位置折减：
     5★ 前腰运动战转化 ≈0.20×0.72≈0.14（×good 成功率 ≈0.65 →
     每脚 big 射门 ≈9% 进球），配合 shot 供给回到一季 5~9 球。 */
  /* 1203.22 巅峰数据上调：斜率 0.040 → 0.050、封顶 0.50 → 0.62。
     与 bigChance 放宽配套（见 simMatch）。转化率只作用于玩家自己的
     射门/头球（扑救走独立模型），所以这是纯粹的「巅峰射手手感」杠杆：
     英超 5★ 射术 17 vs 均值 13.1 → 转化 0.20+3.9×0.050≈0.395（旧 0.356），
     每脚 big 射门进球率 ≈27%（旧 22%）。低级别放大仍被三层约束压住：
     ①persGoalExpect 的球队份额封顶（3★ 0.34 / 5★ 0.62）；
     ②teamBgLam = teamXG - persXG，个人进球算在球队期望之内（1203.4）；
     ③封顶 0.62 只在「远超联赛均值」时才摸到，中游画像（差值 ≈1）几乎不变。
     实测：5★ 抢点前锋 19.3 → 23.5 球，3.5★ 8.4 → 9.3 球，
     4.5★ 16.9 球（0.44 球/场，落在 rating-balance 的 0.25~0.55 区间内）。
     1203.23 全位置巅峰定标：斜率 0.050 → 0.080、封顶 0.62 → 0.95，
     全部走星级门控（5★ 才吃满）。AM 角色额外终结 ×1.9（门控内）——
     前腰 10+20 定标里「10 球」需要后插上射门有真实威胁，
     中场 POS_FIN 0.85 的位置折减保留（不是射手，但顶级前腰能进球）。 */
  const tC=starGate();
  const amFin=(G.fieldRoleId==='AM')?(1+0.9*tC):1;
  return clamp((0.20+(mean-lmConv)*(0.050+0.030*tC))*finMul*amFin,0.04,0.62+0.33*tC);
}

/* 助攻供给系数（1203 攻防平衡）：关键传球/传中 → 助攻的现实门槛。
   旧实现全位置统一 +0.15，后腰/中卫刷助攻没有任何代价 ——
   现实中助攻高度集中在进攻发起点（前腰/边锋/套边翼卫），
   防守球员的助攻是偶发事件。这里按位置 × 角色给转化乘数，
   与 RATING_RULES 的防守收益提升配套：防守球员靠零封/关键防守拿分，
   而不是靠不该属于他的助攻。 */
const ASSIST_SUPPLY_POS={前锋:1.00, 边锋:1.00, 中场:0.80, 边后卫:0.55, 后卫:0.30};
/* 1203.17：角色体系重构（伪九并入拖后中锋、边前腰并入边锋）+ 助攻供给调整。
   · 前腰 AM 1.00→1.15：助攻是前腰的招牌产出（用户反馈加强）
   · 后腰 DM 0.30→0.45：现代后腰的长传调度是真实助攻来源（略加强）
   · 边后卫 wingback 0.75→0.85 / fullback 0.40→0.55（略加强）
   · 拖后中锋 target 0.85→1.00：球助双修，做球是中锋本职
   · 边锋 winger 1.00→1.10：主助次球定位 */
const ASSIST_SUPPLY_ROLE={
  poacher:0.90, target:1.00,
  insidef:1.00, winger:1.10,
  AM:1.15, box2box:0.75, DM:0.45,
  wingback:0.85, fullback:0.55,
  stopper:0.20, ballplaying:0.25
};
function assistSupply(g){
  const gg=g||G;
  const p=ASSIST_SUPPLY_POS[gg.position]!=null?ASSIST_SUPPLY_POS[gg.position]:0.8;
  const r=ASSIST_SUPPLY_ROLE[gg.fieldRoleId];
  return r!=null?r:p;
}
/* 1203.23 全位置巅峰定标：助攻是本次上调的主诉求（用户：「尤其是助攻数据，
   现在整体偏低」）。诊断：关键传球供给充足（36~70/季），瓶颈在转化率仅 5~13%。
   放宽走星级门控 + 角色权重：
   · 基础转化 ×(1+0.3t)、封顶 0.40→0.55、总乘数 0.80→1.60、输出封顶 0.50→0.80
   · 角色供给门控：poacher 0.90→2.0（世界级前锋做球也是真本事，35+10 的「10」）、
     winger 1.10→1.35、insidef 1.00→1.10、AM 1.15→0.90（AM 靠基础转化放宽
     已够 20 助，供给反而收一点防止 25+ 助失控）
   · PEAK_ASSIST_W：box2box/DM/边后卫的放宽打折 —— 他们的招牌是防守/跑动，
     不该变成 15 助攻球员（mid-balance 的 S 率/均分护栏）。 */
const PEAK_ASSIST_W={box2box:0.12, DM:0.30, wingback:0.45, fullback:0.40};
/* big 供给放宽的角色权重（1203.23）：box2box/DM 打折，防止 S 批发 */
const PEAK_BIG_W={box2box:0.4, DM:0.5};
/* 关键传球 → 助攻的转化概率（替代旧的 conversionProb+0.15）：
   基础转化 × 供给系数 × 0.80。1203 三次校准：
   顶级组织者（传球 17）转化 ≈ 0.35×1.0×0.80 ≈ 28%，单季 12~14 助攻；
   后腰/中卫的直塞大多只是关键传球，助攻是偶发事件。 */
function assistConvProb(keys_, weights){
  /* 1203.5：助攻不能复用射门的相对化转化。
     助攻成立与否取决于「队友能不能把这球打进」，那是班底的事，
     不是你的射术相对联赛均值高多少。射门转化改成相对口径后，
     传球/视野在低级别的均值差很小，助攻转化被一起压到下限 ——
     实测赛季助攻跌到 0.0~0.4，组织者彻底失去价值。
     这里保留原来的绝对口径（基准 0.17 / 斜率 0.018），
     再乘位置×角色供给系数：后腰/中卫的直塞多半只是关键传球。 */
  const w=weights||null;
  let v=0,sum=0;
  keys_.forEach((k,i)=>{
    const wt=w?(w[i]!=null?w[i]:1):1;
    v+=(G.attr[k]||0)*wt; sum+=wt;
  });
  const mean=sum?v/sum:10;
  /* 1203.23：星级门控 × 角色权重（见 PEAK_ASSIST_W 注释）。
     低星 t≈0 → 公式退回 1203.22 原样，观感不变。 */
  const tA=starGate()*(PEAK_ASSIST_W[G.fieldRoleId]!=null?PEAK_ASSIST_W[G.fieldRoleId]:1);
  const supA=G.fieldRoleId==='poacher'?0.90+1.10*tA
    :G.fieldRoleId==='winger'?1.10+0.25*tA
    :G.fieldRoleId==='AM'?1.15-0.25*tA
    :G.fieldRoleId==='insidef'?1.00+0.10*tA
    :assistSupply();
  const base=clamp((0.17+(mean-8)*0.018)*(1+0.3*tA),0.06,0.40+0.15*tA);
  return clamp(base*supA*(0.80+0.80*tA),0.02,0.50+0.30*tA);
}

/* 个人进球份额（1203.4 平衡审计，结构性修正）。
   ------------------------------------------------------------
   问题：旧实现里「背景进球」按球队期望算（teamXG×0.86），
   「你的关键点进球」再整个叠加上去 —— 个人产量被双计。实测：
     · 同档位（ratio 1.00）AI 队赛季 GF 44.5，玩家队 GF 72.0，
       多出的 27.5 球恰好等于个人 33.9 球；
     · 个人进球只由「个人属性 vs 联赛均值」决定，与班底完全解耦：
       升班马 atk/def 已削到保级档，球星照样 32 球把球队抬成冠军
       （32 次升级 9 次立即夺冠）。
   真实世界：射手的进球是球队进球的**一部分**（顶级射手约占 25~30%），
   而且弱队创造的机会本来就少 —— 球星在保级队进 15 球，在豪门能进 30 球。
   ------------------------------------------------------------
   模型：persGoalExpect 估「你个人能产出多少」，再换算成
   **占球队期望的份额** supply = persXG / teamXG（封顶 PERS_SHARE_MAX）。
   射门/头球转化统一乘 supply，于是：
     · 个人进球 ≈ teamXG × supply ≤ teamXG × 0.34（占比天然受控）；
     · 班底弱 → teamXG 低 → 个人进球同步下降（弱队带不出统治级数据）；
     · 背景球扣掉 persXG，球队总进球回到模型期望之内（不再虚高）。
   纯确定性计算，**不消耗 RNG**（预览零随机原则）。 */
const PERS_SHARE_MAX = 0.34;   /* 联赛平均水准（3★）球员：最多包办 34% */
/* 1203.5：份额上限随「超出联赛的程度」放宽。
   3★（联赛平均）→ 0.34；5★（远高于联赛）→ 0.62。
   真实世界里低级别联赛的超级射手就是能包办球队大半进球
   （英乙/全国联赛金靴 25~35 球很常见），而英超顶级射手约占 25~30%。
   注意这只改「球队进球的内部分配」，球队总进球仍由 teamXG 锁定 ——
   所以放宽份额不会让弱班底变强，升班马照样先保级。 */
/* 1203.23：5★ 份额上限 0.62 → 0.85（用户定标前锋 35+10，个人占比 ≈45%）。
   放宽仍走星级二次曲线（t²）：4.5★ 只到 0.68、3.5★ 几乎不动。
   个人占比护栏同步按新定标上调（balance-audit ≤48%）——
   「不双计」的结构性约束不变：teamBgLam = teamXG - persXG，
   球队总进球仍由 teamXG 锁定，放宽的只是内部分配。
   1204.6 产量膨胀平衡：保持 0.85 不动。曾试收到 0.68/0.62 ——
   persScale 只乘在进球结算、不作用于助攻，收份额会单向削进球，
   把角色球助比率压翻（winger 助攻>进球、poacher 进球>助攻×3 FAIL），
   且定标 poacher 跌破 ≥32 下限。份额封顶的职责仍是「班底弱→产量低」
   （persScale 随 teamXG 缩放），极端画像的压制交给「个人产出硬上限」
   （PERS_PER_MATCH_CAP，见 persGoalExpect）——那才是球助对称的杠杆。 */
const PERS_SHARE_STAR = 0.85;
/* 未封顶的个人产出估算（≈ 旧模型下你实际能进多少） */
function persGoalRaw(g,oppDef,bigChance){
  const gg=g||G;
  const tier=gg.clubTier;
  /* 射门类事件在 big 池里的权重占比（与 EVENT_BIAS.pos 同源口径）。
     1203.16：中场 0.20→0.26 —— 前腰/全能中场的后插上射门是真实产出，
     旧值把他们的进球估成 0.07/场，persScale 封顶时自我锁死。 */
  const SHOT_SHARE={前锋:0.46, 边锋:0.32, 中场:0.26, 边后卫:0.08, 后卫:0.06};
  const share=SHOT_SHARE[gg.position]!=null?SHOT_SHARE[gg.position]:0.20;
  /* 成功率：与 eventSuccessProb 同一套（big 斜率 0.058 + 巅峰门控 0.017），再吃对手防守 */
  const need=(ATTRS_BY_POS[gg.position]||[]).indexOf('finishing')>=0
    ? {finishing:6,composure:3,technique:1} : {technique:4,composure:3,decisions:3};
  let ab=0,lm=0,tw=0;
  for(const k in need){ ab+=(gg.attr[k]||0)*need[k]; lm+=leagueMean(k,tier)*need[k]; tw+=need[k]; }
  ab=tw?ab/tw:0; lm=tw?lm/tw:10;
  const succ=Math.max(0.07,Math.min(0.96,0.50+(ab-lm)*(0.058+0.017*starGate(gg))));
  const oppF=Math.max(0.70,Math.min(1.22,1-(1-(oppDef||1))*0.55));
  const conv=conversionProb(['finishing','composure','technique'],[6,3,1]);
  /* 定位球供给（1203.9）：主罚手不再打门（纯助攻），不给进球加成；
     得分手的抢点头球仍是进球来源，保留少量额外供给 */
  const spBoost=gg.spTask==='target'?1.05:1.0;
  /* ×1.5 标定：解析式低估了实际关键点产出（实测 21 球 vs 估 14），
     差额来自 ordinary 池的补射/二次进攻与定位球补点。 */
  const raw=10*(bigChance||0.3)*share*succ*oppF*conv*spBoost*1.5;
  return Math.max(0.01,raw);
}
/* 封顶后的个人预期进球：份额上限随星级（超出联赛程度）放宽 */
function persGoalExpect(g,teamXG,oppDef,bigChance){
  const gg=g||G;
  const st=caStars(calcCA(gg),gg.clubTier);
  const t=Math.max(0,Math.min(1,(st-3)/2));
  /* 1203.23：5★ 上限 0.85 走 t² 曲线（4.5★ 0.68 / 3.5★ ≈0.35），低星几乎不动 */
  let cap=PERS_SHARE_MAX+(PERS_SHARE_STAR-PERS_SHARE_MAX)*t*t;
  /* 1204.4 战术倾斜（话语权要求「教练把球权交给你」）。
     ------------------------------------------------------------
     踩过的坑：初版只把**份额上限** +5%，实测对 5★ 完全无效 ——
     顶级球员的个人产出 raw 通常已经低于 teamXG×cap（没触顶），
     抬上限等于什么都没做，却照扣球队 xG ×0.96 → 变成纯负面要求。
     所以倾斜必须同时作用在**产出本身**：
       · raw ×tiltRawMul（终结型 1.12 / 组织型 1.06，1204.7）：
         球权与终结机会真的变多（教练让你多打门）；
       · cap +5%（硬上限 0.90）：触顶的极端画像也能再往上走一点。
     代价在调用方：球队整体 xG ×0.98（见 simMatch）——
     围着你转会让整体效率下降，你多拿的那部分是从队友嘴里抢的。
     净效果：个人净收益为正、球队总期望 −2%，是**取舍**而不是白拿。
     （1204.4 旧值 1.06/0.96 实测对终结型是纯负收益，见 TILT 常量注释。）
     只覆盖一季，赛季推进即失效（tacticsTilt=false）。 */
  let raw=persGoalRaw(gg,oppDef,bigChance);
  /* 1204.6：CA 超出定标锚点的「碾压联赛」段边际递减（见 dimOverCA 注释）。
     定标 CA242 / 5★ 角色画像 CA240 → gate=1 完全不受影响；
     全19 CA285 → gate<1。注意 gate 只乘这里的 raw（persXG 分子），
     **不乘**调用方的 persRaw 分母 —— 两边同乘会互相抵消（persScale
     恒 1），压制就失效了。只压分子时 persScale=gate，进球结算同步
     回落；助攻不受影响，但极端画像进球仍远高于助攻，比率保持。
     teamBgLam = teamXG - persXG：你少进的部分归还背景进球，
     球队总 xG 仍由 teamXG 锁定（不双计结构不变）。 */
  raw*=dimOverCA(calcCA(gg),gg.clubTier);
  /* 1204.8 低级别产量闸门 + 年轻球员折扣（两条独立通道，见常量注释）。
     与 dimOverCA 同样只乘分子，persScale 随之回落，进球结算同步生效。 */
  raw*=(TIER_OUTPUT_MUL[gg.clubTier]||1)*youthOutputMul(gg.age);
  if(gg.tacticsTilt){
    cap=Math.min(0.90,cap+TILT_SHARE_BONUS);
    raw*=tiltRawMul(gg);
  }
  /* 1205.1 P3：教练风格适配（±6%）。与战术倾斜同一挂点、同样只乘 raw，
     不碰 cap 也不碰球队基本盘 —— 教练改变的是「怎么用你」。
     stable / 无教练恒 1.00，逐比特不变。 */
  raw*=coachFitMul(gg);
  return Math.min(raw,teamXG*cap);
}

/* 1205.13 N1：关键处理供给率（bigChance）抽成纯函数。
   病因：预览要显示「产量预期」，必须与实战同源。旧实现把这段公式
   写在 simMatch 内部，UI 无法调用 —— 要么复制一份（两张皮），要么不显示。
   这里整段原样搬出，simMatch 改调它，**公式一字未改**。
   落地前已过 _probe-n1e：三身份 × 8 seed × 12 季整生涯逐比特一致（24/24），
   rngState 一致，函数零 RNG，段内 14 个中间变量在 simMatch 其余部分零引用，
   坏样本（bigBase 0.26→0.30）证红。 */
function bigChanceOf(g,tier){
  const gg=g||G;
  const keys=ATTRS_BY_POS[gg.position]||ATTRS_BY_POS['中场'];
  /* 精神线 → 关键处理比例 */
  const mindKeys=keys.filter(k=>ATTR_DOMAIN[k]==='mind');
  let mindAvg=0;
  mindKeys.forEach(k=>{ mindAvg+=(gg.attr[k]||0); });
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
  bodyKeys.forEach(k=>{ bodyAvg+=(gg.attr[k]||0); });
  bodyAvg=bodyKeys.length?bodyAvg/bodyKeys.length:10;
  const bodyLm=leagueMean('stamina',tier);
  const bodyHeat=clamp(1+(bodyAvg-bodyLm)*0.025,0.90,1.15);
  /* 位置/角色差异：前锋/边锋更容易拿到关键处理，后卫低一些
     角色偏置：进攻角色 ↑，防守角色 ↓ */
  const bigBonus={
    前锋:1.15, 边锋:1.15, 中场:1.05, 边后卫:0.95, 后卫:0.90
  }[gg.position]||1.0;
  /* 1203.17：伪九(.04)并入拖后中锋、边前腰(.06)并入边锋，取融合值 */
  const roleBigAdj={poacher:.03,target:.03,insidef:.04,winger:.04,
    AM:.06,box2box:.02,DM:-.03,
    wingback:.03,fullback:-.04,stopper:-.05,ballplaying:-.02}[gg.fieldRoleId]||0;
  /* 1203 三次校准：基准 0.26 → 0.23、斜率 0.028 → 0.020、封顶 0.62 → 0.52。
     1203.22 巅峰数据上调：基准 0.23 → 0.26、斜率 0.020 → 0.024、封顶 0.52 → 0.60。
     玩家反馈「巅峰期没有球王的数据，玩的不爽」。实测（8 seed 星级精确画像）：
     旧值下英超 5★ 抢点型前锋只有 19.3 球 / 6.98 分 / 评级分 0.79（S 3/8），
     够不上「大杀四方」的观感。放宽 big 供给 + 转化率（见 conversionProb）后
     5★ 回到 23~26 球 / 7.1 分 / 评级分 0.87（S 6/8），而 3.5★ 只从 8.4 → 9.3 球
     （+11%），4.5★ 14.8 → 16.9 球 —— 收益集中在「远高于联赛」的巅峰画像，
     低星与中游几乎不动，星级单调性与个人占比护栏（≤40%）全部保持。
     斜率同步放宽是因为精神线差值在低级别更大，只抬基准会让低级别先顶到封顶。 */
  /* 1203.22：供给放宽只作用于进攻位置（前锋/边锋/中场，bigBonus≥1.05）。
     边后卫/后卫保留旧基准 —— 实测全位置放宽会把防守 big 池一起扩大，
     防守失败镜头随之增多，3.5★ 中卫 <5.0 场次占比 4.6%→5.9%，
     顶穿 rating-balance 的 ≤5% 护栏。巅峰数据诉求是进球/助攻，
     防守球员的关键镜头供给不需要加量（他们的评分靠零封/防守支柱）。 */
  const bigUp=bigBonus>=1.05;
  /* 1203.23 全位置巅峰定标：进攻位置的 big 供给再放宽（0.26→0.32 / 0.024→0.030 /
     0.60→0.72），全部走星级门控。PEAK_BIG_W：box2box/DM 的放宽打折 ——
     他们的评分靠零封/防守支柱，big 池放宽会让 S 批发（mid-balance 护栏）。 */
  const tB=starGate(gg)*(PEAK_BIG_W[gg.fieldRoleId]!=null?PEAK_BIG_W[gg.fieldRoleId]:1);
  const bigBase=bigUp?0.26+0.06*tB:0.23, bigSlope=bigUp?0.024+0.006*tB:0.020, bigCap=bigUp?0.60+0.12*tB:0.52;
  return clamp((bigBase+(mindAvg-mindLm)*bigSlope)*bigBonus*bodyHeat+roleBigAdj,0.10,bigCap);
}

/* 1205.13 N1：产量预览（「典型一场我能产出多少」）
   ============================================================
   病因：玩家看得到 CA、星级、属性条，却看不到这些数字最终换算成
   多少进球 —— 训练/转会/角色选择全凭感觉。而引擎里五层门控
   （dimOverCA / 级别闸门 / 年轻折扣 / 份额封顶 / 星级门控）默默做功，
   玩家「属性全 19 却进不了球」时完全不知道被哪一层拦了。
   ------------------------------------------------------------
   【口径的三次自查（都是测量缺陷，不是模型缺陷）】
   ① 属性缩放被 Math.min(20,...) 截断 → 「目标 CA285」实际只到 244，
      测的不是目标画像。改二分逼近 + 报告实际 CA。
   ② 「中性对手」不能用 oppDef=1 + 主队 lam.h。真实联赛对手 def 均值
      t1=0.818 / t3=0.976 / t5=1.152，**不等于 1**；且一季 19 主 19 客。
      初版预览 teamXG 1.988 vs 实战 0.716（差 2.8 倍）。正解：对手取
      本级联赛对手 atk/def 均值，主客各半 (lh.h+la.a)/2。修正后逐场
      persXG 实/预比 均值 1.000、sd 0.087、区间 [0.88,1.13]。
   ③ **不报「本季预计 N 球」**。真实进球/persXG 24 样本均值 0.655、
      sd 0.446、区间 [0.00,1.73] —— 天才 4 个 seed 整季 0~1 球。
      单季方差远大于均值，报整季数字等于撒谎。只报每场预期。
   ------------------------------------------------------------
   【同源铁律】不复制任何公式：bigChanceOf / persGoalRaw /
   persGoalExpect / matchAtkDef / leagueMatchLambda 全部复用实战函数。
   零 RNG（不抽 form，固定 form=1），纯读不改 G。
   ------------------------------------------------------------
   【门控归因的更正】原分析报告说「五层门控 starGate/dimOverCA/
   TIER_OUTPUT_MUL/youthOutputMul/PERS_SHARE_STAR」。8 个真实画像实测：
   份额封顶**全部不触顶**（gated 0.066~1.15 vs 封顶 0.309~2.32）；
   starGate(t⁴) 在低星画像恒 0，只通过 bigChance/转化率间接作用。
   真正做功的是 dimOverCA / TIER_OUTPUT_MUL / youthOutputMul 三层。
   照抄「五层」会把玩家引向不起作用的层 —— 所以 UI 只列净效果 ≠1 的层，
   份额封顶仅在真的触顶时出现。 */
function outputPreview(g){
  const gg=g||G;
  if(!gg||!gg.league||!gg.league.teams) return null;
  const tier=gg.clubTier;
  const me=gg.league.teams.find(x=>x.idx===gg.clubIdx);
  if(!me) return null;
  const ops=gg.league.teams.filter(t=>t.idx!==gg.clubIdx);
  if(!ops.length) return null;
  const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:1;
  const oAtk=avg(ops.map(t=>t.atk||1)), oDef=avg(ops.map(t=>t.def||1));
  /* form=1：预览不抽当场发挥（那是 RNG）。中性口径 = 你的正常水平 */
  const eff=matchAtkDef(me,1);
  const mine={atk:eff.atk,def:eff.def,style:me.style||'balanced'};
  const theirs={atk:oAtk,def:oDef,style:'balanced'};
  const lh=leagueMatchLambda(mine,theirs), la=leagueMatchLambda(theirs,mine);
  /* 主客各半（一季 19 主 19 客）。战术倾斜/袖标与实战同挂点，
     战术节奏取 normal（预览是「典型一场」，不是某一场的战术设置）。 */
  const teamXG=clamp((lh.h+la.a)/2*(gg.tacticsTilt?TILT_TEAM_XG:1)*captainXgMul(gg),0.45,3.6);
  const big=bigChanceOf(gg,tier);
  const raw=persGoalRaw(gg,oDef,big);
  const ca=calcCA(gg), stars=caStars(ca,tier);
  /* 三层真正做功的门控（与 persGoalExpect 内部同序、同函数） */
  const dim=dimOverCA(ca,tier);
  const tm=TIER_OUTPUT_MUL[tier]||1;
  const ym=youthOutputMul(gg.age);
  const cf=coachFitMul(gg);
  const tilt=gg.tacticsTilt?tiltRawMul(gg):1;
  const gated=raw*dim*tm*ym*cf*tilt;
  const t=Math.max(0,Math.min(1,(stars-3)/2));
  let cap=PERS_SHARE_MAX+(PERS_SHARE_STAR-PERS_SHARE_MAX)*t*t;
  if(gg.tacticsTilt) cap=Math.min(0.90,cap+TILT_SHARE_BONUS);
  const expect=persGoalExpect(gg,teamXG,oDef,big);
  const ceiling=teamXG*cap;
  return {
    expect, teamXG, share:teamXG>0?expect/teamXG:0,
    raw, gated, cap, ceiling, capped:gated>ceiling+1e-9,
    bigChance:big, oppDef:oDef, ca, stars, tier,
    /* 门控分解：只列净效果，UI 过滤 ≈1 的层 */
    gates:[
      {key:'dim',   mul:dim, label:'碾压本级递减',
       why:'CA 超出本级定标锚点 '+Math.round(leagueCAMean(tier)*STAR_BASE_RATIO+1.5*PLAYER_SPREAD_CA)+' 后，超出部分只按 '+Math.round(DIM_OVER_TAIL*100)+'% 计价'},
      {key:'tier',  mul:tm,  label:'联赛机会质量',
       why:'级别越低，同样的统治力能兑换的进球越少（队友供给/机会质量）'},
      {key:'youth', mul:ym,  label:'年轻球员折扣',
       why:'对抗、决断稳定性与教练信任度需要时间，24 岁起不再打折'},
      {key:'coach', mul:cf,  label:'教练风格适配',
       why:'教练的用法与你的位置特点是否合拍'},
      {key:'tilt',  mul:tilt,label:'战术倾斜',
       why:'全队围着你转：个人产出上调，球队总期望 −2%'}
    ],
    /* 份额封顶只在真触顶时才是「拦你的那一层」 */
    capGate:{mul:ceiling>0?Math.min(1,ceiling/Math.max(1e-9,gated)):1,
             label:'球队份额上限',
             why:'一支球队的进球盘子就这么大，你最多包办 '+Math.round(cap*100)+'%'}
  };
}

/* ---------- 单场仿真 ----------
   出场完全由定位决定（不再掷骰，见 data.js ROLE_PLAN）：
   · 核心球员：首发，体能跌破 20% 才换下，评分再差也不换
   · 常规先发：首发，65~80 分钟随机计划换下（到点必换）；
     体能跌破 40% 或连续 3 个关键点低于 6.0 会提前换下
   · 有用一员：下半场开始（45'）替补登场，连续 2 个关键点低于 6.0 换下
   （1202.6：边缘球员已移除，三档定位都登场）
   每个关键点先判断「是否关键处理」（精神线决定比例）：
   关键处理走 big 事件池（进球/助攻/扑救），普通处理走 ordinary 池。 */
function simMatch(G_, opp, isHome, tactic, h1Seed, opts){
  /* 1205.0c 伤缺观战：在伤 → 不登场，球队按「没有你」的基本盘踢。
     四条路径（手动/自动/模拟/收官）都经过这里，一次拦截全覆盖。
     比分走与 leaguePlayRound 相同的 AI 泊松（leagueMatchLambda），
     强度剔除球员份额（teamBaseOnly）—— 与冬窗「没有你的前半程」同口径。
     不抽 form、不消耗比赛事件 RNG；stable 档 playerInjury 恒 null，
     整段跳过，逐比特不变。杯赛不走这里（cupPlayWeek 有独立伤缺分支）。 */
  if(playerInjured(G_)){
    let myT=null, opT=null;
    if(G_.league&&G_.league.teams){
      myT=G_.league.teams.find(x=>x.idx===G_.clubIdx)||null;
      opT=G_.league.teams.find(x=>x.name===opp)||null;
    }
    const meB=myT?teamBaseOnly(myT):{atk:1,def:1};
    let opB=opT?{atk:opT.atk||1,def:opT.def||1,style:opT.style||'balanced'}:null;
    if(opts&&opts.oppTeam) opB={atk:opts.oppTeam.atk||1,def:opts.oppTeam.def||1,style:opts.oppTeam.style||'balanced'};
    if(!opB) opB={atk:1,def:1,style:'balanced'};
    const mySide={atk:meB.atk,def:meB.def,style:(myT&&myT.style)||'balanced'};
    const h=isHome?mySide:opB, a=isHome?opB:mySide;
    const lam=leagueMatchLambda(h,a);
    const gh=leaguePoisson(lam.h), ga=leaguePoisson(lam.a);
    const score=isHome?[gh,ga]:[ga,gh];
    return spectateResult(G_,score,{opp,isHome,
      xg:{my:isHome?lam.h:lam.a,opp:isHome?lam.a:lam.h}});
  }

  /* opts（1203 Phase C，可选）：
     · oppTeam  {atk,def,style,name,tier} —— 杯赛对手不在本级联赛表里，
       必须显式传入，否则查不到会退化成 atk=def=1（均势），
       跨级别杯赛就没有强弱可言了。
     · planOverride  出场计划覆盖 —— 杯赛「轮换」用 CUP_ROTATE_PLAN。
     · noGrowth      保留字段（杯赛成长在 settleCupMatch 里单独处理） */
  opts=opts||{};
  /* 半场战术（只作用于下半场）：
     · tempo    加快节奏：关键点 5→7、成功率 ×0.93、体能消耗 ×1.12
     · cautious 保持耐心：关键点 5→3、成功率 ×1.10、体能消耗 ×0.86
     （倍率统一在 data.js 的 TAC_NODES / TAC_SUCC_RATE / TAC_COST_RATE）
     h1Seed：续场种子——上半场已由战术版播放，切换后从半场状态直接续踢 */
  const tac=tactic==='tempo'?'tempo':tactic==='cautious'?'cautious':'normal';
  /* 事件分布偏置：加快节奏偏进攻/策应，保持耐心偏防守/定位球
     （两组倍率围绕 1 平衡；事件总量由 TAC_NODES 的下半场节拍数控制） */
  const TAC_DIR_A = tac==='tempo'?1.35 : tac==='cautious'?0.70 : 1;   /* 进攻策应类 */
  const TAC_DIR_D = tac==='tempo'?0.70 : tac==='cautious'?1.35 : 1;   /* 防守定位球类 */
  /* 战术对体能与成功率的倍率（统一从 data.js 的 TAC_*_RATE 取） */
  const TAC_SUCC = TAC_SUCC_RATE[tac] || 1;
  const TAC_COST = TAC_COST_RATE[tac] || 1;
  const plan=opts.planOverride||appearancePlan(G_);
  const tier=G_.clubTier;
  const costPerMin=matchCostPt(tier,G_)/90;      /* 每分钟消耗点数（含位置系数） */
  const maxFit=fitMax(G_);
  const fitBefore=G_.fitness;
  /* 疲劳系数（1203）：开场体能不足 → 事件成功率打折 */
  const fitPctBefore=fitPctOf(G_,fitBefore);
  const fatigue=fatigueMul(fitPctBefore);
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
  /* 杯赛对手（1203）：跨级别球队不在本级联赛表里，按名字查必然落空。
     显式传入的 oppTeam 优先 —— 否则英超队打全国联赛队会被当成均势。 */
  if(opts.oppTeam){
    oppAtk=opts.oppTeam.atk||1;
    oppDef=opts.oppTeam.def||1;
    oppStyle=opts.oppTeam.style||'balanced';
  }
  /* 难度系数：对强防守，处理球的成功率下降；对弱防守上升 */
  const oppFactor=clamp(1-(1-oppDef)*0.55,0.70,1.22);

  /* ---- 1203.6 球员当场发挥波动 ----
     球队实力 = W_TEAM×定位 + W_PLAYER×球员质量，而球员那一份
     每场兑现多少是随机的（详见 league.js playerFormRoll）。
     · 续场（h1Seed）必须复用上半场抽到的因子，否则换战术后强度跳变。
     · 疲劳压制：体能见底时球星的发挥上限被砍 —— 「跑不动了谈何超神」。
     · 只有真正结算比赛才抽（消耗 RNG）；预览路径传 form=1。 */
  let form;
  const meTeam=(G_ && G_.league && G_.league.teams)
    ? G_.league.teams.find(x=>x.idx===G_.clubIdx) : null;
  if(h1Seed && typeof h1Seed.form==='number'){
    form=h1Seed.form;
  }else if(typeof opts.form==='number' && opts.form>0){
    form=opts.form;                      /* 显式指定（测试/预览用） */
  }else{
    /* 惯性状态存在球队对象上，与 leaguePlayRound 的 AI 路径共用 */
    const prev=meTeam?meTeam.pForm:undefined;
    /* 1205.1 P3：brutal 的个人发挥方差 ×1.5（formVarMul）。
       只放大**偏离 1 的部分**，均值仍锚在 1 —— 否则长期期望漂移，
       整季平衡失控（这是 playerFormRoll 的既有铁律）。
       stable/drama 倍率 1，逐比特不变。 */
    form=playerFormRoll(prev,narrativeCfg(G_).formVarMul||1);
    /* 体能对发挥的压制：满体能不衰减，空体能最多砍到 0.55 */
    form=Math.max(PLAYER_FORM_MIN, form*(0.55+0.45*clamp(fitPctBefore,0,1)));
    if(meTeam) meTeam.pForm=form;
  }
  /* 用当场因子重新混合我方攻防（对手是纯 AI 队，不吃波动）。
     1203.7：球员发挥不分主客场，主客差由球队期望 BASE_H/A 承担。 */
  if(meTeam && meTeam.plAtk!=null && meTeam.wPlayer){
    const eff=matchAtkDef(meTeam, form);
    myAtk=eff.atk; myDef=eff.def;
  }

  /* 防守综合能力：只作为「个人对球队失球」的修正，平均值 = 1.0 */
  const defNeed=POS_DEF_NEED[G_.position]||POS_DEF_NEED['中场'];
  let defEff=0, defLm=0, defW=0;
  for(const k in defNeed){
    defEff+=(G_.attr[k]||0)*defNeed[k];
    defLm+=leagueMean(k,tier)*defNeed[k];
    defW+=defNeed[k];
  }
  defEff=defW?defEff/defW:10; defLm=defW?defLm/defW:10;
  /* 1203：斜率 0.045 → 0.065。防守型球员「守得住」必须真的改变比分：
     属性高联赛均值 4 点的中卫，能把对手期望进球压掉约 26%（旧版只有 18%）。
     上限同步放宽（0.50~1.55），顶级防守者面对弱攻队可以接近零封。 */
  const defFactor=clamp(1.0-(defEff-defLm)*0.065,0.50,1.55);
  /* 主客场期望进球：强队打弱队的差距由 atk/def 指数体现，档位只用于文案 */
  const homeSide=isHome?{atk:myAtk,def:myDef,style:myStyle}:{atk:oppAtk,def:oppDef,style:oppStyle};
  const awaySide=isHome?{atk:oppAtk,def:oppDef,style:oppStyle}:{atk:myAtk,def:myDef,style:myStyle};
  const lam=leagueMatchLambda(homeSide,awaySide);
  /* 1203.5 战术语义：节奏是**双方共享**的。
     加快节奏 = 攻防转换变快，双方机会都更容易打成（互捅）；
     保持耐心 = 回合被拖慢，双方都更难打成。
     所以 TAC_SUCC 同时乘到我方与对手的期望进球上。
     战术只作用于下半场，整场期望按「半场权重 0.5」折算：
       lam × (1 + (TAC_SUCC-1) × 0.5)
     这样「加快节奏」真的会让比分变大（两边都涨），
     而不是只有我方受益 —— 代价是体能，不是成功率。 */
  const tacXG=1+(TAC_SUCC-1)*0.5;
  /* 1204.4 战术倾斜的代价：球队整体期望 ×0.98（1204.7：0.96→0.98）。
     「让全队围着你转」在真实足球里是有成本的 —— 进攻套路变单一、
     队友的跑位要为你的习惯让路。所以个人份额 +5% 不是白拿的：
     球队总进球期望降 2%，你多拿的那部分是从队友嘴里抢的。
     这条护栏保证「战术倾斜」不会变成纯增益（平衡审计的关键约束）。
     旧值 0.96 对终结型角色是纯负收益（代价传导 > 个人收益），
     1204.7 收窄到 0.98 并按角色差异化 raw 乘数（见 TILT 常量注释）。 */
  const tiltXG=G_.tacticsTilt?TILT_TEAM_XG:1;
  /* 1205.1 P3：队长袖标的更衣室加成（球队整体期望 ×1.02）。
     与战术倾斜相反 —— 袖标是「队友愿意为你多跑一步」，是净增益，
     但幅度只有 2%，且要熬满 3 季年资 + 核心定位 + 近况达标才拿得到。
     无袖标（含 stable 档）恒 1，逐比特不变。 */
  const capXG=captainXgMul(G_);
  const teamXG=clamp((isHome?lam.h:lam.a)*tacXG*tiltXG*capXG,0.45,3.6);
  /* 不登场的球员不该用自己的防守属性影响比分：场上是另外 11 个人。
     1202.6：边缘球员已移除，三档定位都登场，防守影响恒生效。 */
  const oppXG=clamp((isHome?lam.a:lam.h)*defFactor*tacXG,0.45,3.6);

  /* ---- 出场判定 ---- */
  const starter=plan.start;
  const benchOn=!starter;

  /* ---- 关键点时间 ----
     先排出全场的关键点（上下半场各 8 个），再据此决定出场时机：
     · 首发：全部参与
     · 有用一员：下半场第 1~3 个关键节点随机一个登场（不是固定位置）
     这样「替补登场」和「换人」用的是同一套时间轴，不会出现 40 分钟上场这种矛盾 */
  /* 关键点数量：上半场全级别 5 个（KEY_NODES_BY_TIER）；
     下半场由战术决定（TAC_NODES：保持现状 5 / 加快节奏 7 / 保持耐心 3） */
  const nodesPerHalf=KEY_NODES_BY_TIER[tier]||5;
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
  /* 计划换人（常规先发 65~80'）比体能见底更早时，镜头窗口以计划换人为终点，
     否则下半场关键点会排到已被换下之后、全部作废 */
  if(!benchOn && plan.subAt) stayEnd=Math.min(stayEnd,plan.subAt);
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
    if(plan.fromExact){
      /* 精确登场（杯赛「轮换」）：承诺 45' 登场就必须 45' 登场。
         常规替补的随机登场时刻（45' 后前 3 个关键点里挑一个）会挑到 68',
         实际只踢 22 分钟 —— 与出场选择面板承诺的「踢下半场」不符。 */
      startMin=enterAfter;
    }else{
      /* 登场节点：下半场第 1~3 个关键点随机选一个（不能早于 enterAfter） */
      const candidates=allKeyTimes.filter(m=>m>=enterAfter).slice(0,3);
      if(candidates.length){
        startMin=candidates[ri(0,candidates.length-1)];
      }else{
        startMin=Math.max(46,enterAfter+1);
      }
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
  /* bigChance 前置：背景进球要扣掉个人预期进球，必须先知道 big 供给率 */
  /* 1205.13 N1：整段抽为 bigChanceOf（公式未改），预览与实战同源 */
  const bigChance=bigChanceOf(G_,tier);

  const tlFrom=h1Seed?46:1;
  /* 1203.4 平衡审计（结构性修正）：个人进球必须算在球队期望**之内**。
     旧实现 teamBg = teamXG×0.86，再把关键点进球整个叠加上去 ——
     等于球队总进球 ≈ teamXG + 个人进球（双计）。后果实测：
       · 同档位（ratio 1.00）AI 队赛季 GF 44.5，玩家队 GF 72.0，
         多出的 27.5 球恰好等于个人 33.9 球；
       · 班底再弱也拦不住个人产量 —— 升班马 atk/def 已被削到保级档，
         球星照样 32 球把球队抬成冠军（32 次升级 9 次立即夺冠）。
     真实世界里射手的进球是球队进球的**一部分**（顶级射手约占 25~30%），
     不是额外附赠。这里先从球队期望里扣掉「你自己的预期进球」，
     剩下的才交给背景进球：你强 → 你进的多、队友进的少；
     班底弱 → 球队总期望低 → 你能进的也被压缩。 */
  const persXG=persGoalExpect(G_,teamXG,oppDef,bigChance);
  /* 个人产量缩放：封顶后 / 未封顶估算。班底弱 → teamXG 低 → 缩放小 →
     你在保级队进 15 球而不是 32 球（真实顶级射手的处境差异）。
     班底足够强时缩放 = 1，个人产量完全由能力决定（爽感保留）。
     1204.7：分母**不带**倾斜乘数，上限放到 tiltGoalMul（见下）。
     1204.4~1204.6 的两难：分母同乘 → 比值恒等、倾斜被抵消；
     分母不同乘但上限仍是 1 → 缩放 >1 被钳回 1，同样抵消。
     两条路都只剩球队 xG 的纯代价。正解是「只乘分子 + 放开上限」：
       · 未触顶：persScale = tiltRawMul（1.12 / 1.06），进球结算真的变多；
       · 已触顶：persScale = teamXG×cap / persRaw，收益被份额上限吃掉一部分
         （cap +5% 补偿），符合「盘子就这么大」的直觉；
       · dimOverCA 仍只乘分子 → 极端画像 persScale = gate×tilt，压制不失效。
     teamBgLam = teamXG − persXG 已把放大后的个人预期扣掉，
     球队总盘子仍锁在 teamXG（×0.98），不存在双计。 */
  const persRaw=persGoalRaw(G_,oppDef,bigChance);
  const tiltGoalMul=G_.tacticsTilt?tiltRawMul(G_):1;
  const persScale=clamp(persXG/persRaw,0.15,tiltGoalMul);
  const teamBgLam=clamp(teamXG-persXG,0.05,2.8);
  let teamBg=poisson(teamBgLam);
  let oppBg=poisson(clamp(oppXG*0.82,0.08,3));
  if(h1Seed){
    /* 下半场背景进球重新随机，量按整场期望的剩余比例折算 */
    teamBg=poisson(clamp(teamBgLam*0.5,0.05,1.6));
    oppBg=poisson(clamp(oppXG*0.82*0.5,0.08,1.8));
  }
  const timeline=[];
  keyTimes.forEach(m=>{ if(m>=tlFrom) timeline.push({minute:m,kind:'key'}); });
  /* 计划换人：常规先发的 65~80' 下场（每场随机），写进时间线，保证分钟数与界面一致 */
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

  /* ------------------------------------------------------------
     1205.17 C3 · 意外日程落地（drama/brutal 专属，stable 恒 null）
     插入点：timeline 组装完毕之后、beats 回放之前 —— 此时所有进球
     分钟已定，红牌筛除/乌龙改判都作用于「已生成的事实」，不重掷泊松。
     ------------------------------------------------------------ */
  const incidents=rollMatchIncidents(G_,h1Seed);
  let incRed=null, incOwnGoal=null;
  if(incidents.red){
    const rd=incidents.red;
    /* 红牌分钟之后的该方背景进球：每球掷一次 rnd()<0.15 则筛除
       （期望 ×0.85）。只删「进球」，near（射门未果）不动 ——
       少打一人首先少的是进球，不是进攻尝试。
       筛除从后往前遍历（splice 安全）；被删的球连分钟一起消失，
       后续 pick 文案的消耗次数随之减少 —— 这是 drama 专属分支，
       stable 一次都不进来。
       续场（h1Seed）：只筛 tlFrom 之后的球；上半场的筛除已在
       战术版里发生过、比分随 h1EndScore 带入，不能重复筛。 */
    for(let i=timeline.length-1;i>=0;i--){
      const it=timeline[i];
      if(it.kind==='bg'&&it.side===rd.side&&!it.near&&it.minute>rd.minute&&it.minute>=tlFrom){
        if(rnd()<0.15) timeline.splice(i,1);
      }
    }
    /* 红牌拍本体：插进时间线（kind:'red'），回放时生成 incident 拍 */
    if(rd.minute>=tlFrom){
      timeline.push({minute:rd.minute,kind:'red',side:rd.side});
      timeline.sort((a,b)=>a.minute-b.minute||(a.kind==='key'?-1:1));
      incRed={side:rd.side,minute:rd.minute};
    }else{
      /* 续场且红牌发生在上半场：拍已播过，只继承「少一人」的筛除效果 */
      incRed={side:rd.side,minute:rd.minute,h1:true};
    }
  }
  if(incidents.ownGoal){
    /* 乌龙改判：找该方（犯错方）在 tlFrom 之后的第一粒背景进球，
       标记 ownGoal —— 比分不变（球本来就进了），回放时换文案、
       不算个人产出。找不到候选（该方本场没进球）→ 乌龙自然取消，
       不凭空造球。零额外 RNG。
       续场（h1Seed）：种子带上半场已改判乌龙的分钟（h1Incidents.
       ownGoal.minute）。**只有乌龙真的发生在上半场（minute<=45）
       才跳过下半场改判** —— 同一场只掷一次乌龙，不能出现两粒；
       若乌龙在下半场（minute>45）或上半场自然取消（该方没进球），
       下半场版仍改判自己的第一粒候选球（三版下半场各自随机，
       乌龙分钟可以不同，但每版恒 1 粒）。 */
    const og=incidents.ownGoal;
    const ogDone=h1Seed&&h1Seed.h1Incidents&&h1Seed.h1Incidents.ownGoal
      &&typeof h1Seed.h1Incidents.ownGoal.minute==='number'
      &&h1Seed.h1Incidents.ownGoal.minute<=45;
    if(!ogDone){
      const cand=timeline.find(it=>it.kind==='bg'&&!it.near
        &&it.side===(og.side===0?1:0)&&it.minute>=tlFrom);
      /* 注意：乌龙是「犯错方把球碰进自家门」→ 进球记在**对方**名下。
         og.side=犯错方，所以候选球是 side=1-og.side 的进球。 */
      if(cand){ cand.ownGoal=true; cand.ogSide=og.side; incOwnGoal={side:og.side,minute:cand.minute}; }
    }
  }

  /* 上半场末比分作为起点：free 版从 tactical 版的半场比分继续累积，
     下半场 beat 的 score 才能与已播放的上半场衔接（否则会比分倒退/跳变） */
  const score=h1Seed?[h1Seed.h1EndScore[0],h1Seed.h1EndScore[1]]:[0,0];
  const beats=[];
  let goals=0,assists=0,keyPasses=0,tackles=0;
  let concededPersonal=0;   /* 你的防守失误直接导致的丢球数（用于贡献值扣分） */
  /* free 版从半场状态续踢：上半场的个人统计（进球/助攻/抢断…）用种子带入，
     否则下半场节拍的累计统计与已播放的上半场对不上 */
  if(h1Seed && h1Seed.h1Stats){
    const hs=h1Seed.h1Stats;
    goals=hs.goals||0; assists=hs.assists||0; keyPasses=hs.keyPasses||0;
    tackles=hs.tackles||0; concededPersonal=hs.concededPersonal||0;
  }
  /* 三维贡献分项计数器 */
  let m_idx_shotOn=0, m_idx_duelWin=0, m_idx_offballGood=0, m_idx_block=0;
  let minutes=0,subbed=false,subMinute=0;
  if(h1Seed){
    /* 半场时可能已被换下（体能不足/表现不佳，发生在 45' 换人判断）：
       free 版必须继承这个状态，否则下半场会「复活」一个已被换下的人 */
    subbed=!!h1Seed.h1Subbed; subMinute=h1Seed.h1SubMinute||0;
  }
  /* 1203.12：起步分真正读 RATING_RULES.start。
     旧版硬编码 starter?6.5:6.4，表里后卫/边后卫写的 6.3 从来没生效（死值），
     于是「按位置差异化起步」这个设计意图一直是空的。
     现在五个位置统一 6.5 起步，位置差异全部交给事件杠杆与终场加成 ——
     起步分不该替事件奖惩背锅。替补仍低 0.1（登场晚、样本少）。 */
  const RRstart=(RATING_RULES[G_.position]||RATING_RULES['中场']).start||6.5;
  const startRating=starter?RRstart:RRstart-0.1;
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
    /* 1203.8：分钟数交给 HUD，文案只写「为什么下场、什么感受」 */
    const txt= why==='体能不足'
      ? '你扶着膝盖喘了口气，场边已经举起换人牌——腿灌了铅，这场到此为止。'
      : why==='计划'
      ? '场边举起换人牌，教练拍了拍你的肩。按计划下场，把力气留给下一场。'
      : '教练在场边摇了摇头，换人牌举起。你低着头走下场，今晚不属于你。';
    beats.push({type:'sub',minute:min,text:txt,why});
  };

  beats.push({type:'kickoff',minute:0,
    text:starter?'开场哨响。你踩了踩草皮，迎着看台的声浪跑向自己的位置。'
                :'开场哨响。你裹着外套坐在替补席，眼睛一刻没离开场内。'});
  /* 1205.2：替补登场拍（benchOn）仍在这里紧跟 kickoff push，**数组顺序不动**。
     原因（逐比特铁律）：后面 scene 过场拍要不要 push，取决于
     `sm > beats[beats.length-1].minute`，而 push 时会 pick(FILLER_TEXTS)
     消耗一次 rnd()。把 benchOn 挪到时间轴中段会改变那个 prevMin，
     于是「要不要播过场」翻转 → stable 整条随机流漂移。
     播放顺序的修正放在 UI 层（ui.js orderBeatsForPlay）：
     数据不动、只改呈现顺序，既修好「66' 登场却回到 12'」的观感，
     又保证引擎 RNG 序列逐比特不变。 */
  if(benchOn) beats.push({type:'benchOn',minute:onMinuteText(startMin),text:'教练冲你点了点头。你扯掉外套跑向场边——属于你的时间开始了。'});


  const posEvents=MATCH_EVENTS[G_.position]||MATCH_EVENTS['中场'];
  const RR=RATING_RULES[G_.position]||RATING_RULES['中场'];
  /* 定位球事件：主罚手/得分手才有专属池；比赛里的事件权重占小比例。
     1202.6：「不参与」已移除，兜底默认主罚手。 */
  const spTask=G_.spTask||'taker';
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
      前锋:{shot:2.5,keypass:1.4,duel:1.8,offball:1.6},
      边锋:{dribble:2.6,shot:1.9,keypass:2.2,cross:1.6,defend:0.9},
      中场:{keypass:2.4,pass:1.4,tackle:1.8,shot:1.3,defend:1.4},
      边后卫:{tackle:1.8,cross:2.0,defend:1.6,keypass:0.8,shot:0.4},
      后卫:{tackle:2.6,duel:2.2,header:1.8,keypass:0.5,shot:0.3}
    },
    /* 角色偏置：在位置基准上再乘一层 */
    role:{
      /* 前锋（1203.17：伪九号并入拖后中锋）
         突前前锋吃射门；拖后中锋球助双修 —— 背身对抗保留，
         并入伪九的做球戏份（keypass/pass），射门不再压到 0.9 */
      poacher:{shot:1.7,keypass:0.75}, target:{duel:1.9,shot:1.1,keypass:2.0,pass:1.2,offball:1.2},
      /* 边锋（1203.17：边前腰并入边锋）：内锋吃内切射门；
         边锋主助次球 —— 并入边前腰的肋部组织（keypass/pass），
         传中抬权重，射门从 1.4 收到 0.8。
         1203.23 巅峰定标：射门权重星级门控上调（insidef 1.5→1.8 /
         winger 0.8→2.9）—— 边锋 20+15 的「20 球」需要内切/抢点有真实戏份，
         低星仍走旧权重（主助次球定位不变）。 */
      insidef:{dribble:1.8,shot:1.5+0.3*starGate(G_)},
      winger:{dribble:1.6,shot:0.8+2.1*starGate(G_),keypass:2.0,cross:1.8,pass:1.3},
      /* 中场：前腰吃进攻输出 / 后腰吃扫荡
         1203：AM keypass 2.0→1.6（组织核心助攻 26→13 的供给端），
         DM/wingback/fullback tackle 同步收（抢断回到现实频次）
         1203.16：AM/box2box shot 抬到 3.2/2.6 —— 三线等概率机制下
         tech 线里 keypass 条目多（5 条 vs shot 3 条），射门被稀释到
         每场 0.4 次，5★ 前腰一季只有 1 球（现实 8~15 球）。
         抬权重后 shot 占 tech 线 ≈30%，回到每场 ~1 次后插上打门。 */
      AM:{keypass:2.2,shot:5.0,pass:1.2,tackle:0.6},
      box2box:{tackle:1.3,shot:4.0,keypass:1.6},
      DM:{tackle:1.7,defend:1.5,keypass:0.5,shot:0.4},
      /* 边后卫 / 后卫 */
      wingback:{cross:2.2,pass:1.3,tackle:0.6},
      fullback:{tackle:1.2,defend:1.6,cross:0.6},
      stopper:{tackle:1.6,duel:1.8,header:1.3},
      ballplaying:{defend:1.6,duel:1.5,tackle:0.8,keypass:1.2}
    }
  };
  const posBias=EVENT_BIAS.pos[G_.position]||{};
  const roleBias=EVENT_BIAS.role[G_.fieldRoleId]||{};

  for(const item of timeline){
    if(subbed && item.kind==='key') continue;

    /* 计划换人：到点必换（常规先发 65~80' 随机，appearancePlan 每场掷一次）。
       旧版加了「体能<65% 才执行」的前置条件，高耐力先发实测平均 89.9 分钟，
       与界面承诺不符。体能更差时仍可能提前被 fitCheck 换下。
       核心球员 subAt=0，永远走不到这里。 */
    if(item.kind==='planSub'){
      if(!subbed && !benchOn){
        drainTo(item.minute);
        doSub(item.minute,'计划');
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

    /* 1205.17 C3 · 红牌拍（drama/brutal 专属）：不改比分、不动评分
       （被罚下的是队友/对手，不是你 —— 你吃红牌属于伤病/纪律系统，
       本批不做）。文案按立场分流：我方少一人是坏消息，对手少一人是机会。
       零 RNG（文案是固定句，不 pick 池）—— 红牌的随机性已在日程里掷完。 */
    if(item.kind==='red'){
      const txt=item.side===0
        ?'队友一次飞铲亮到了鞋钉，主裁直接掏出红牌。少打一人，剩下的时间每一脚都得算着踢。'
        :'对手的中卫拉倒了单刀的队友，红牌！对方少一人，这是属于你们的时间。';
      beats.push({type:'incident',kind:'red',minute:item.minute,side:item.side,
        text:txt,score:[score[0],score[1]],rating});
      continue;
    }

    if(!benchOn && !halftimeDone && item.minute>45){
      drainTo(45); halftimeDone=true;
      beats.push({type:'halftime',minute:45,score:[score[0],score[1]],rating,fit,
        fitPct:fitPctOf(G_,fit),
        text:`半场结束，比分 ${scoreTxt()}。${score[0]>score[1]?'带着领先回更衣室，脚步都轻快了些。':score[0]<score[1]?'落后着走进球员通道，更衣室里没人说话。':'平分秋色，下半场才是见真章的时候。'}`});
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
      /* 上下半场关键处理率一致（数量增减由节点数负责，成功率由 TAC_SUCC 负责） */
      /* 1203：基准 0.29 → 0.26。big 池是进球/助攻/关键防守的总供给，
         旧值下顶级前锋单季 48 球、组织核心 33 助攻，远超现实标尺。 */
      const isBig=rnd()<bigChance;
      /* big 池 = 位置事件 + 定位球任务事件（主罚手/得分手专属） */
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
         定位球事件低权重（真实比赛一场的直接定位球攻门机会很有限）。
         1203 三次校准：setpiece 1.1→0.45、点球 0.22→0.07、抢点 1.1→0.55 ——
         旧权重下主罚手每场能拿到 1.5+ 次定位球 big 事件，单季点球/任意球
         进球 10+，是进球虚高的最大隐形供给。 */
      const inH2=item.minute>45 && tac!=='normal';
      const evWeight=(t,e)=>{
        let w=posBias[t]||1;
        w*=roleBias[t]||1;
        if(inH2){
          /* 分布偏置：进攻策应类 vs 防守定位球类 */
          if(t==='shot'||t==='keypass'||t==='cross'||t==='dribble'||t==='header') w*=TAC_DIR_A;
          else w*=TAC_DIR_D;
        }
        if(t==='setpiece') return w*(e.kind==='penalty'?0.05:0.30);
        if(t==='setpieceHeader') return w*0.40;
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
      /* 主罚手事件（1203.9）：不再打门 —— 定位球专司助攻。
         池里全部是传球事件，选中哪条就用哪条，不再掷「打门/传球」骰。
         点球大战的主罚仍归主罚手（见 cups.js cupPenalties）。 */
      let type=type0, ev=ev0;
      if(type0==='setpiece' && spTask==='taker'){
        const pool=(SETPIECE_EVENTS.taker.big.setpiece)||[];
        if(pool.length){ ev=pool[ri(0,pool.length-1)]; type='setpiece'; }
      }
      /* 面对强防守，处理球更难；面对漏勺防线，机会更多 */
      /* 战术成功率倍率：加快节奏 ×0.93（仓促），保持耐心 ×1.10（稳） */
      /* 疲劳倍率（1203）：开场体能 <60% 时处理质量下降 */
      const tacFactor=(item.minute>45 && tac!=='normal')?TAC_SUCC:1;
      const p=clamp(eventSuccessProb(ev.need,isBig)*oppFactor*tacFactor*fatigue,0.05,0.97);
      const good=rnd()<p;
      let delta=0, outcome='', highlight='';
      const ruleKey=type;
      const rules=RR[ruleKey]||RR[type]||{good:.08,bad:-.08};
      const scoredBefore=score[0], concededBefore=score[1];

      if(type==='shot'||type==='setpiece'||type==='header'||type==='setpieceHeader'){
        const kind=ev.kind||'open';
        const isPass=(ev.pass===true);   /* 主罚传球分支：fkpass / corner 走传球逻辑 */
        if(isPass){
          /* 定位球传球：按 keypass 规则结算（助攻/关键传球/被断）
             1203.9：助攻转化看 传球+技术+决断（偏技术与精神，不看射门） */
          const passRules=RR.keypass||{assist:.36,created:.12,bad:0};
          if(good){
            if(rnd()<assistConvProb(['passing','technique','decisions'],[5,3,2])){
              assists++; score[0]++; delta=passRules.assist||.36; highlight='assist';
              outcome=pick([
                '你把定位球开进禁区，队友前点甩头攻门得手！',
                '定位球吊到中路，队友包抄推射入网！',
                '你把球送到后点，队友铲射破门！',
                '你的角球旋向门前，队友高高跃起把球砸进网窝！']);
            }else{
              keyPasses++; delta=passRules.created||.12; highlight='good';
              outcome=pick([
                '这脚球的落点极佳，可惜队友包抄慢了半步！',
                '球旋向小禁区，门将出击抢在队友之前把球击远！',
                '你的传球找到后点，队友的头球却擦着立柱偏出！']);
            }
          }else{
            delta=passRules.bad||0; highlight=delta<0?'bad':'good';
            outcome=pick([
              '定位球被对方前点顶出了禁区。',
              '这脚球开得太靠近门将，直接被摘走。',
              '你的传球意图被看穿，防守球员提前卡位。',
              '球开得又平又急，第一点被对方解围出边线。']);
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
        /* 每种射门方式各有一套完整说法（v1201.13 重写，1203.8 扩池）。
           旧版的 goal 是「半句话」——'皮球应声入网'、'头球势大力沉，直窜网窝'，
           靠外面拼一个「！」收尾。读起来像解说词被掐掉一半：
           「皮球应声入网」缺主语、「任意球绕过人墙，直挂死角」缺动作的落点。
           现在每条 goal 都是**独立成句**的（自带标点），外面不再拼感叹号。
           同时给每种方式补了「球门位置 / 门将反应」这类具体信息 ——
           点球说门将判断方向、头球说起跳、远射说下坠。
           1203.8：goal/saved 改为多句池，同一个赛季不会反复读同一句。 */
        const T={
          penalty:{
            goal:['你把点球推进右下角，门将扑向了另一边！',
                  '你骗过门将的重心，把球轻轻推向反方向！',
                  '助跑，停顿，推射中路——门将已经倒向一侧！'],
            saved:['门将赌对了方向，单掌把你的点球挡出！',
                   '你射门的角度太正，门将用腿把球挡了出来！',
                   '门将扑对了方向，指尖蹭到皮球，球偏出立柱！'],
            miss:['点球砸在立柱外侧弹了出来，你抱头站在原地。',
                  '门将横身扑了出去，把你的点球按在门线上。',
                  '这脚点球推得太偏，皮球从门柱边滑出底线。',
                  '你发力过猛，点球高出横梁飞进了看台。']
          },
          fk:{
            goal:['任意球越过人墙后突然下坠，直挂球门右上角！',
                  '你兜出一记弧线，皮球绕开人墙钻进近角！',
                  '这脚任意球贴着草皮穿过人墙缝隙，窜入网窝！'],
            saved:['门将腾空而起，单掌把任意球托出横梁！',
                   '门将飞身侧扑，指尖把球拨出了立柱！',
                   '门将站位极佳，稳稳把任意球抱在怀里。'],
            miss:['任意球高出横梁，皮球一路飞向了看台。',
                  '球撞在人墙上弹了回来，这个机会就没了。',
                  '任意球擦着立柱外侧飞出，就差了那么一点。',
                  '弧线兜得太大，皮球绕着球门转出了底线。']
          },
          header:{
            goal:['你甩开盯防，头球直窜球门死角！',
                  '你高高跃起，把球狠狠砸进网窝！',
                  '你抢在门将之前轻轻一蹭，皮球变向滚进球门！'],
            saved:['门将反应极快，单掌把球托出横梁！',
                   '你顶得太正，门将原地把球挡了出来！',
                   '门将出击抢先一步，把球从你头顶摘走。'],
            miss:['头球顶偏了方向，皮球从远门柱一侧滑出底线。',
                  '头球高出横梁，你落地时双手抱住了头。',
                  '起跳时机差了半拍，皮球擦着你的发梢飞过去。',
                  '你顶到了球，但角度太刁，砸在边网上。']
          },
          open:{
            goal:['你大力抽射，皮球窜进球门远角！',
                  '你冷静推射近角，门将扑救不及！',
                  '你起脚兜射远角，皮球划着弧线钻进网窝！',
                  '你一脚低射穿过人缝，皮球贴着立柱滚进球门！'],
            saved:['门将飞身扑出，把球挡在门线之外！',
                   '门将下地极快，用腿把球挡出底线！',
                   '你射得太正，门将双拳把球击出禁区！'],
            miss:['射门擦着立柱外侧偏出，你自己都不敢相信。',
                  '这脚射门稍稍高出横梁，皮球飞向看台。',
                  '后卫在门线上伸腿把球挡了出来。',
                  '支撑脚打滑，这脚射门软绵绵地偏出了球门。',
                  '你想打个上角，皮球却重重砸在横梁上弹出。']
          }
        }[kind]||{goal:['皮球滚进球门！'],saved:['门将把球扑出！'],
                  miss:['射门偏出了球门，机会就这么过去。','这次机会没能把握住，你摇着头往回走。']};
        /* 1203 三次校准：点球固定 0.75×good ≈ 0.51 净命中（含主罚压力），
           不再随射术无限放大。任意球/运动战走 conversionProb。 */
        if(good){
          if(rnd()<(kind==='penalty'?0.75:conversionProb(convKeys,convW))*persScale){
            goals++; score[0]++; delta=(rules.goal||.5); highlight='goal';
            outcome=pick(T.goal);
          }else{
            const big=rnd()<(RR.missBigChance||0);
            if(!big) m_idx_shotOn++;
            delta=big?(rules.missBig!=null?rules.missBig:rules.created):(rules.created!=null?rules.created:rules.good);
            highlight=delta<0?'bad':'good';
            outcome=big?pick(T.miss):pick(T.saved);
          }
        }else{
          delta=rules.bad!=null?rules.bad:-.08; highlight='bad';
          outcome=pick(T.miss);
        }
        }   /* ← end of !isPass branch */
      }else if(type==='keypass'){
        if(good){
          /* 关键传球 = 已经撕开防线的一脚；转化吃位置/角色供给系数
             （1203：组织核心仍是助攻大户，后腰/中卫的直塞大多只是关键传球） */
          if(rnd()<assistConvProb(['passing','vision','technique'])){
            assists++; score[0]++; delta=rules.assist||.35; highlight='assist';
            outcome=pick([
              '你的直塞撕开了防线，队友单刀推射破门！',
              '队友前点包抄，一脚把球撞进网窝！',
              '队友接球后冷静推射远角，球进了！',
              '你把球挑过防线，队友跟上把球捅进球门！',
              '你的传球落点极佳，队友头球顶进！',
              '你手术刀般的直塞，队友顺势一抹推射得手！',
              '你脚后跟一磕，插上的队友迎球怒射入网！']);
          }else{
            keyPasses++; delta=rules.created||.12; highlight='good';
            outcome=pick([
              '球从两名后卫之间穿过，队友拿到就是单刀！',
              '你的直塞恰到好处，可惜队友的射门被门将扑出！',
              '这脚传球撕开了防线，队友却把球停大了一步！',
              '你送出致命一传，队友的推射擦着立柱偏出！']);
          }
        }else{
          delta=rules.bad||0; highlight=delta<0?'bad':'good';
          outcome=pick([
            '传球被对手提前判断，一脚断了下来。',
            '这脚球传得太平，被对方中场截走了。',
            '你和队友跑位没对上，球权交了出去。',
            '你想打身后，球却被出击的门将抢先拿到。',
            '直塞的力量大了，皮球直接滚出了底线。']);
        }
      }else if(type==='cross'){
        /* 边后卫传中：成功 = 直接形成助攻机会（翼卫供给高、稳妥边后卫低） */
        if(good){
          if(rnd()<assistConvProb(['passing','technique','vision'])){
            assists++; score[0]++; delta=rules.assist||.36; highlight='assist';
            outcome=pick([
              '你的传中落点极佳，队友前点甩头攻门得手！',
              '你下底回敲，队友中路包抄推射入网！',
              '球越过门将飞向后点，队友铲射破门！',
              '你的传中绕过前点，后点队友凌空垫射入网！']);
          }else{
            keyPasses++; delta=rules.created||.14; highlight='good';
            outcome=pick([
              '这脚传中又快又平，可惜队友包抄慢了半步！',
              '你的传中找到队友，头球却顶得太正被门将没收！',
              '球旋向门前，混战中队友的捅射被后卫挡出！']);
          }
        }else{
          delta=rules.bad||-.10; highlight='bad';
          outcome=pick([
            '传中被对方前点顶了出来。',
            '这脚球传得太靠近门将，被直接摘走。',
            '传中力量大了，球直接飞出底线。',
            '封堵的球员伸腿一挡，球弹出边线。']);
        }
      }else if(type==='dribble'){
        if(good){ delta=rules.good||.08; highlight='good';
          outcome=pick([
            '你一个变向摆脱了防守球员，把球带出包围圈。',
            '你护住皮球转身，甩开了贴在你身后的那个人。',
            '球从防守球员两腿间漏过，你继续向前推进。',
            '你一个急停再启动，防守的人扑了个空。',
            '你把球往回一扣，晃开角度继续向前。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick([
            '球被对手从侧面捅走，这次进攻就此中断。',
            '你被一路挤出边线，球权易主。',
            '身体对抗中你没站稳，皮球被抢了去。',
            '你趟大了一步，补防的人把球断下。',
            '对手且战且退，突然下脚把球捅走。']); }
      }else if(type==='pass'){
        if(good){ keyPasses++; delta=rules.good||.05; highlight='good';
          outcome=pick([
            '球权稳稳转移过去，进攻继续向前推进。',
            '这脚球处理得很干净，队友接得舒服。',
            '队友顺利接应，球队重新把节奏握在手里。',
            '你一脚出球分去弱侧，对方的防线被扯动了。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick([
            '传球被断下，对手就地发起反击。',
            '球出了边线，这次进攻被打断。',
            '你和接应的队友没对上点，球权丢了。',
            '这脚球传得拖泥带水，被上抢的人截走。']); }
      }else if(type==='offball'){
        if(good) m_idx_offballGood++;
        delta=good?(rules.good||.06):(rules.bad||-.06);
        highlight=good?'good':'bad';
        outcome=good
          ?pick(['你的跑动带走一名后卫，队友那边空了出来。',
                 '你突然前插，为持球的队友拉出了传球线路。',
                 '你在边路扯开宽度，球队的进攻有了出口。',
                 '你一个折线跑甩开盯防，接球面前一片开阔。'])
          :pick(['盯防的人始终贴着你，一整段跑动都没拿到球。',
                 '你伸手要球，但队友把球传去了另一边。',
                 '你跑出了空当，可传球慢了半拍，机会过去了。',
                 '你刚启动，边裁的旗子已经举了起来。']);
      }else       if(type==='defend'||type==='tackle'){
        if(good){
        /* 1203：关键防守比例 0.6 → 0.35。旧值下顶级中卫单季抢断 67+、
           边后卫 63，现实中卫约 40~55、边后卫 40~50 次拦截/抢断。
           其余成功防守是干扰/补位（低杠杆），评分靠零封+防守支柱兜底。 */
          const keyDef=rnd()<0.35;
          if(keyDef){ tackles++; m_idx_block++; }
          delta=keyDef?(rules.block||.22):(rules.good||.06);
          highlight=keyDef?'block':'good';
          outcome=keyDef
            ?pick(['你抢先一步把球断下，对手的进攻就此终止！',
                   '你卡住位置，把球从对方脚下捅走！',
                   '你一次干净的铲断，皮球滚到队友脚下！',
                   '你看准出球线路，半路把球截了下来！',
                   '你贴身一挤，对方脚下踉跄，球权易主！'])
            :pick(['你贴上去干扰，对方的传球线路被压窄了。',
                   '你补到位置上，对手只能把球回传。',
                   '你封住了正面，对手被迫横传重新组织。',
                   '你且退且防，把对手逼去了边路。']);
        }else{
          /* 1203.5：个人失误丢球也要吃战术节奏（互捅的另一半）。
             加快节奏 = 双方都更容易打成，你被打穿的概率同样上升；
             保持耐心 = 回合拖慢，双方都更难打成。
             旧实现这里是固定 0.22，完全不看战术 —— 于是「加快节奏」
             只让我方期望涨、对手实际进球反而降，互捅成了一句空话。 */
          const defTac=(item.minute>45 && tac!=='normal')?TAC_SUCC:1;
          if(rnd()<clamp((0.22-(defEff-defLm)*0.02)*defTac,0.08,0.40)){
            score[1]++; concededPersonal++; delta=rules.concede||-.3; highlight='conceded';
            outcome=pick([
              '你被对手一步过掉，对方直接把球送进球门。',
              '你伸腿去拦却扑了个空，对手从容推射得分。',
              '你的防区被撕开，对手抓住这次机会攻入一球。',
              '你上抢冒了顶，对手长驱直入把球打进。',
              '你盯的人突然前插，你跟丢了，对方一蹴而就。']);
          }else{
            delta=rules.bad||-.18;
            outcome=pick([
              '对手抢先一步出脚，好在队友及时补了上来。',
              '你被过了，但队友回追把球破坏出边线。',
              '这次防守没顶住，好在后卫把球挡了出去。',
              '你脚下慢了半拍，幸亏门将出击化解了险情。']);
          }
        }
      }else if(type==='duel'){
        if(good) m_idx_duelWin++;
        delta=good?(rules.good||.08):(rules.bad||-.12);
        highlight=good?'good':'bad';
        outcome=good
          ?pick(['你顶住对方的冲撞，抢先一步把球控住。',
                 '你在空中赢得这次争顶，把球顶向队友。',
                 '身体对抗里你占了上风，皮球落到了你脚下。',
                 '你卡住身位把对方倚在身后，从容把球领走。'])
          :pick(['对方的重心压得更稳，你被顶开，球权易主。',
                 '这次争顶你起跳晚了，球被对手顶走。',
                 '你在对抗中失去平衡，皮球被对手抢了去。',
                 '对方肩膀一沉把你挤开，抢先捅到了球。']);
      /* v1201.19：删掉 claim / save 两个分支。
         ------------------------------------------------------------
         玩家问：「现在已经没有门将角色了，检查一下这些扑救标签是给谁用的」。
         查的结果：MATCH_EVENTS 里五个位置（前锋/边锋/中场/后卫/边后卫）
         能产出的事件类型只有 pass / dribble / offball / shot / keypass /
         cross / defend / tackle / duel / header / setpiece，
         **没有任何事件会产出 type==='claim' 或 'save'** ——
         这两个分支是「游戏曾经有门将」时期留下的死代码：
         它们里面的文案（出击摘球、横身扑救、扑救脱手…）、
         saves++ 计数、以及 UI 上的「扑救」徽标，永远不会被执行。
         死代码比缺失更危险：它让「扑救」这个标签在样式中存在、
         在徽标映射里存在，看起来像一条真规则。
         所以整段删掉，UI 侧的 save 徽标/配色一并移除。 */
      }else if(type==='setpieceHeader'){
        /* 定位球抢点：good = 抢到点；随后掷头球转化 */
        if(good){
          if(rnd()<conversionProb(['heading','jumping','composure'],[5,3,2])*persScale){
            goals++; score[0]++; delta=(rules.goal||rules.header&&rules.header.goal||.5); highlight='goal';
            outcome=pick(['你压着后卫起跳，头球砸进球门！',
                          '你在人群中高高跃起，把球顶进死角！',
                          '你抢在前点甩头，皮球擦着门柱进网！',
                          '你后点包抄到位，一头把球顶进空门！']);
          }else{
            delta=.10; highlight='good';
            outcome=pick(['你抢到了第一点，可惜头球顶偏，球滑出底线。',
                          '你在空中把球顶向球门，可它擦着立柱飞出。',
                          '你顶到了球，门将却神奇地把它托出横梁。']);
          }
        }else{
          delta=rules.bad!=null?rules.bad:-.08; highlight='bad';
          outcome=pick(['对手把你卡在身后，你连起跳的空间都没抢到。',
                        '你被两个人夹住，皮球从头顶飞了过去。',
                        '你被推得失去平衡，这次抢点完全没碰到球。',
                        '对方中卫抢先起跳，把球顶出了禁区。']);
        }
      }else{
        delta=good?.05:-.05;
        outcome=good
          ?pick(['你把这次处理做得很干净，球队顺利过渡。',
                 '你做出了正确的选择，进攻继续推进。',
                 '这脚处理得很合理，没有给对手留下机会。',
                 '你稳稳把球领到空当，节奏没有断。'])
          :pick(['这次处理不够果断，机会从你脚下溜走了。',
                 '你犹豫了一下，对手已经贴了上来。',
                 '这脚球处理得有些草率，球权交了出去。',
                 '你想得太多，出球慢了，被对手围了上来。']);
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
        goals,assists,keyPasses,tackles,concededPersonal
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
      /* 1205.2：不在场上分两种 —— 「已被换下」与「还没登场」。
         旧版 offPitch 只等于 subbed，于是替补球员坐在板凳上的那 20~35 分钟，
         播的全是「你回追不及 / 队友把球做给你」这类在场视角文案，
         与「第 66 分钟替补登场」的说明直接打架（玩家实测第 7 问）。
         现在拆成三个状态：
           onPitch  = 正在场上（首发未被换下 / 替补已登场）
           subbed   = 已被换下（离场后，场边视角 teamGoalOff）
           preOn    = 尚未登场（替补席视角 teamGoalBench）
         **随机流铁律**：pick() 恒消耗一次 rnd()，换池不改变消耗次数；
         但评分加减是「按分钟算」的既有口径，这里**一个字都不动**
         （仍只在 !subbed 时加减），否则整条 stable 评分链与全部平衡护栏漂移。
         文案池按 preOn/subbed 分流，评分口径不变 —— 这是本次修复的边界。 */
      const preOn=benchOn && !subbed && item.minute<startMin;
      const offPitch=subbed||preOn;
      if(!offPitch) drainTo(item.minute);

      if(item.near){
        /* ---- 未果：比分不变，评分不变 ---- */
        const pool=preOn
          ?(item.side===0?BG_EVENTS.teamMissBench:BG_EVENTS.oppMissBench)
          :(item.side===0?BG_EVENTS.teamMiss:BG_EVENTS.oppMiss);
        const ev=pick(pool);
        beats.push({type:'bg',minute:item.minute,side:item.side,offPitch,preOn,
          near:true,phase:'open',narrative:ev.narrative,outcome:ev.miss,
          score:[score[0],score[1]],rating});
      }else{
        /* ---- 进球 ---- */
        score[item.side]++;
        const RRbg=RR;
        /* 1205.17 C3 · 乌龙改判：item.ownGoal=true 时这粒球是「犯错方
           把球碰进自家门」—— 比分照加（球本来就进了，上面已 ++），
           但**不算任何人的个人产出**：评分不动（既不加队友进球的
           +0.05，也不扣失球的 defend），文案换乌龙专用句。
           评分口径 `!subbed` 对普通进球一个字不动 —— 乌龙是新增分支，
           不是修改既有口径。 */
        if(item.ownGoal){
          const ogTxt=item.ogSide===0
            ?'解围的队友伸脚一挡，皮球变线吊过自家门将——乌龙球。记分牌翻了，替补席一片死寂。'
            :'对手后卫慌乱中把球挡进自家大门——乌龙球！你们没做什么，比分却改写了。';
          beats.push({type:'incident',kind:'ownGoal',minute:item.minute,side:item.side,
            ogSide:item.ogSide,text:ogTxt,score:[score[0],score[1]],rating});
          continue;
        }
        /* 评分口径保持旧版 `!subbed`（不是 `!offPitch`）：
           「还没登场」时段的球队进球/失球仍按既有规则轻微计入评分，
           这是 1203 以来全部平衡护栏的基准，改它等于重标定整条评分链。
           本次只修「文案视角 + 播放顺序」，不动数值。 */
        if(!subbed){
          if(item.side===1){
            /* 1203.12：清掉 RRbg.save 死代码（门将角色早已移除，
               没有任何位置有 save 条目）。无 defend 条目的位置（前锋）
               走 −.15 兜底：象征性回防责任，不是主要责任人。 */
            const defRules=RRbg.defend||{concede:-.15};
            rating=clamp(rating+(defRules.concede!=null?defRules.concede*0.4:-0.10),RRbg.min||4.5,9.9);
          }else{
            rating=clamp(rating+0.05,RRbg.min||4.5,9.9);
          }
        }
        let ev;
        if(preOn){
          /* 还没登场：替补席视角（外套没脱、随时准备被叫到名字） */
          const pool=item.side===0?BG_EVENTS.teamGoalBench:BG_EVENTS.oppGoalBench;
          ev=pick(pool);
        }else if(subbed){
          /* 离场后的进球用旁观视角的成对文案 */
          const pool=item.side===0?BG_EVENTS.teamGoalOff:BG_EVENTS.oppGoalOff;
          ev=pick(pool);
        }else{
          const pool=item.side===0?BG_EVENTS.teamGoal:BG_EVENTS.oppGoal;
          ev=pick(pool);
        }
        beats.push({type:'bg',minute:item.minute,side:item.side,offPitch,preOn,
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

  /* 关键防守：后卫/后腰的价值不在数据栏里（1203 重做，1203.12 校准）。
     · 防守支柱：关键防守 ≥DEF_PILLAR_COUNT(2) 次 +DEF_PILLAR_BONUS
     · 零封：防守位置/角色出场 ≥60' 且球队没丢球 +DEF_CLEAN_SHEET_BONUS
     防守球员从此有一条不依赖进球助攻的 8 分之路。 */
  if(tackles>=DEF_PILLAR_COUNT) addBonus(DEF_PILLAR_BONUS,'防守支柱');
  /* 1203.16 防守统治：关键防守 ≥3 次再叠一层大奖（与支柱不互斥）。
     进攻端有帽子戏法 +0.85 / 梅开二度 +0.45 的跳分通道，防守端
     原来只有 +0.24/+0.32 的小杠杆 —— DM/box2box 踢得再好均分也
     停在 6.8。这一条给「一己之力守住比赛」一个对标的大奖。
     门槛 3：实测 ≥4 只有 0.3% 场次（形同虚设），≥3 约 3~4%，
     与帽子戏法的稀有度同量级。 */
  if(tackles>=DEF_DOMINATE_COUNT) addBonus(DEF_DOMINATE_BONUS,'防守统治');
  const isDefRole=DEF_CS_POSITIONS.indexOf(G_.position)>=0||DEF_CS_ROLES.indexOf(G_.fieldRoleId)>=0;
  const cleanSheet=isDefRole && minutes>=DEF_CLEAN_SHEET_MIN && score[1]===0;
  /* 1203.12：零封只补「赛果修正没给到的那部分」。
     零封必然不败，resultRatingAdj 已经按净胜球给过 +0.2/+0.5，
     再无条件叠满额零封加成就是双重奖励 —— 实测 4.5★ 边翼卫
     （零封率 34%）均分反超顶级射手 0.20 分，方向反了。
     现在取 max(0, 零封额 − 已得赛果分)：大胜零封不再额外加，
     0-0 闷平（赛果 0 分）才拿满额 —— 那正是防守球员最硬的产出。 */
  if(cleanSheet){
    const csNet=Math.max(0,DEF_CLEAN_SHEET_BONUS-Math.max(0,resultRatingAdj(score[0],score[1])));
    addBonus(Math.round(csNet*100)/100,'零封');
  }

  /* 旧实现在这里统一 -0.18「整体压分」，那是 10 个关键点全盛期留下的补丁，
     目的是压住噪声、避免「什么都做了一点」也能上 7 分。
     现在低杠杆事件已经收窄到 ±0.045，再统一压分只会把整条曲线往下拽，
     让 27 球的赛季也停在 6.7 —— 所以去掉。
     只保留一个极轻的基线修正：无任何产出且球队也没赢，才轻微拉低。

     1203.12：「无产出」必须按位置判定本职。旧版一律看 goals/assists，
     而中卫本来就不进球 —— 实测这条压分对中卫 68% 的场次生效、
     对前锋 51%，等于额外给防守端加了一道税。
     现在防守位置/角色看「关键防守 + 零封」，进攻位置仍看球/助。 */
  const noOutput=isDefRole
    ? (tackles===0 && !cleanSheet)
    : (goals===0 && assists===0);
  if(noOutput && !win) rating -= 0.10;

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
  if(noOutput && !win) ftAdjust.push({v:-0.10, label:'整体压分'});
  /* 1205.17 C3 · 绝杀叙事拍（drama/brutal 专属，stable 恒无）：
     不改比分、不动评分 —— 90' 的比分与评分链已经全部算完，这里只挂
     「最后一球发生在 80' 之后且决定胜负」的既有事实，在终场哨前补一条
     叙事拍。判定零 RNG：遍历 beats 找最后一粒改比分的拍（key 进球/
     bg 进球/乌龙），分钟 ≥80 且最终分差恰 1 球且该球属于胜方。
     绝杀是「事实的复述」，不是新事件 —— 所以 stable 也可以有同款
     叙事？不行：stable 的 beats 序列逐比特锁死，插拍会改变
     lastLiveBeats/preRating 的取数路径。挂 matchIncidents 分支。 */
  let incLateWin=null;
  if(narrativeCfg(G_).matchIncidents && Math.abs(score[0]-score[1])===1){
    const winSide=score[0]>score[1]?0:1;
    /* 只看 bg 进球与乌龙（都带 side）；key 个人进球的 side 恒 0（你），
       但 key 拍的 highlight 判定要排除 assist —— 助攻不改比分。 */
    let lastGoal=null;
    for(const b of beats){
      if(b.type==='bg'&&!b.near&&b.side===winSide) lastGoal=b;
      else if(b.type==='incident'&&b.kind==='ownGoal'&&b.side===winSide) lastGoal=b;
      else if(b.type==='key'&&b.highlight==='goal'&&winSide===0) lastGoal=b;
    }
    if(lastGoal&&lastGoal.minute>=80){
      incLateWin={minute:lastGoal.minute,side:winSide};
      const lwTxt=winSide===0
        ?`第 ${lastGoal.minute} 分钟的那粒球，直到终场哨响都没有被改写——绝杀。看台的声浪到现在还压不下来。`
        :`第 ${lastGoal.minute} 分钟丢的那粒球，成了压垮比赛的最后一根稻草——被绝杀。没人说话，只有客队球迷在唱。`;
      beats.push({type:'incident',kind:'lateWin',minute:89,side:winSide,
        text:lwTxt,score:[score[0],score[1]],rating});
    }
  }
  beats.push({
    type:'fulltime',minute:90,score:[score[0],score[1]],rating,motm,
    minutes,goals,assists,keyPasses,tackles,subbed,subMinute,win,draw,
    preRating:preFullRating, adjust:ftAdjust
  });

  /* 三维贡献：进攻（球/助/射正）/ 策应（关键传球/对抗/跑位）/ 防守（抢断/封堵/零封/丢球责任）
     评分本身不再折进贡献——评分已经反映在评分栏，这里只看硬产出与失误。
     1203：防守权重上调（tackles .30→.45 / block .20→.30），
     零封按场计入 —— 顶级防守赛季的贡献不再天然低于进攻赛季。 */
  const contribution={
    atk: goals*1.0 + (m_idx_shotOn||0)*0.15,
    org: assists*0.8 + keyPasses*0.25 + (m_idx_duelWin||0)*0.08 + (m_idx_offballGood||0)*0.10,
    def: tackles*0.55 + (m_idx_block||0)*0.30 - concededPersonal*0.45 + (cleanSheet?DEF_CS_CONTRIB:0)
  };
  contribution.atk=Math.round(contribution.atk*10)/10;
  contribution.org=Math.round(contribution.org*10)/10;
  contribution.def=Math.round(contribution.def*10)/10;
  return {
    played:true,starter,benchOn,onMinute:startMin,goals,assists,keyPasses,tackles,
    concededPersonal,cleanSheet,contribution,rating,motm,startRating,score,win,draw,opp,isHome,
    rawCA,effCA,fitBefore,fitAfter:fit,fitCost:Math.max(0,Math.round(fitBefore-fit)),
    minutes,subbed,subMinute,roleId:plan.roleId,beats,bonus,
    /* 1203.6：本场球员发挥因子。续场必须复用，否则换战术后球队强度跳变。 */
    form,
    /* 1203 Phase C：本场双方期望进球。杯赛加时赛按 1/3 场复用同一套强度，
       不重跑 simMatch（重跑会把 90 分钟的数据再算一遍）。 */
    xg:{my:teamXG,opp:oppXG},
    /* 1205.17 C3：本场意外（stable 恒 {red:null,ownGoal:null,lateWin:null}）。
       供续场种子提取与赛后展示；不携带任何数值修正。 */
    incidents:{red:incRed,ownGoal:incOwnGoal,lateWin:incLateWin},
    /* 本场全部意外拍（含续场上半场已播的）：simMatchWithPlan 拼接
       beats 后从这里回填，保证 m.incidents 与 m.beats 永远一致。 */
    incidentBeats:beats.filter(b=>b.type==='incident')
  };
}
function onMinuteText(m){ return m; }

/* ---------- 比赛成长（按三线权重分配） ----------
   1203：比赛成长吃年龄曲线（matchAgeFactor）。
   17~26 全额：年轻时比赛是第二引擎；27~30 平台期比赛只维持不增长
   （1205.6 M3：维持系数 0.15，四季累计 CA +3.7，不再是「比赛白踢」）；
   31+ 递减：老将通过高水平比赛延缓衰退，但不再净增长。
   收益仍由「联赛级别 × 评分 × 出场时间」决定 ——
   想变强必须往上爬：低级别踢到 30 岁也摸不到英超 5★。 */
function matchGrowth(m){
  if(!m.played || !(m.minutes>0)) return [];
  const af=matchAgeFactor(G.age);
  if(af<=0) return [];
  const tierMul=MATCH_GROWTH_BY_TIER[G.clubTier]||1;
  const keys=ATTRS_BY_POS[G.position]||ATTRS_BY_POS['中场'];
  const base=MATCH_GROWTH_BASE
    *(m.rating/(MATCH_RATING_BASE||6.0))
    *(m.minutes/90)
    *tierMul*learnMul(G)*af;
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
  /* 1205.3 方案 A：逐场累积「产量口径乘数」（级别闸门 × 年轻折扣），
     advanceSeason 按出场加权归档进 summary.gradeMul —— 评级分母与
     产量分子回到同一量纲。联赛与杯赛共用 recordMatch，杯赛场次
     同样按玩家所属级别计价（persGoalExpect 用的就是 gg.clubTier）。
     纯累积零 RNG，stable 比赛流逐比特不变。老档无字段 → ||0 兜底。 */
  G.seasonStats.gradeMulAcc=(G.seasonStats.gradeMulAcc||0)
    +(TIER_OUTPUT_MUL[G.clubTier]||1)*youthOutputMul(G.age);
  /* v1201.19：累加出场分钟，供「现状」格显示场均出场。
     老存档没有 minutes 字段，用 ||0 兜底。 */
  G.seasonStats.minutes=(G.seasonStats.minutes||0)+(m.minutes||0);
  G.seasonStats.goals+=m.goals;
  G.seasonStats.assists+=m.assists;
  G.seasonStats.keyPasses=(G.seasonStats.keyPasses||0)+(m.keyPasses||0);   /* 赛季打分用：策应贡献 */
  G.seasonStats.tackles=(G.seasonStats.tackles||0)+(m.tackles||0);         /* 赛季打分用：防守贡献 */
  G.seasonStats.ratings.push(m.rating);
  if(m.motm) G.seasonStats.motm=(G.seasonStats.motm||0)+1;
  /* 1203.1：联赛独立统计（杯赛走 settleCupMatch 的 cupApps/cupGoals/cupAssists）。
     recordMatch 只被联赛路径（applyWeekResult）与杯赛路径共用，
     这里用 m.cupId 区分：有 cupId = 杯赛，不计入联赛小计。 */
  if(!m.cupId){
    const S=G.seasonStats;
    S.lgApps=(S.lgApps||0)+1;
    S.lgGoals=(S.lgGoals||0)+m.goals;
    S.lgAssists=(S.lgAssists||0)+m.assists;
    S.lgMinutes=(S.lgMinutes||0)+(m.minutes||0);
    if(!Array.isArray(S.lgRatings)) S.lgRatings=[];
    S.lgRatings.push(m.rating);
    if(m.motm) S.lgMotm=(S.lgMotm||0)+1;
  }
  G.careerStats.apps++;
  G.careerStats.goals+=m.goals;
  G.careerStats.assists+=m.assists;
  if(m.motm) G.careerStats.motm++;
  G.careerStats.ratings.push(m.rating);
  /* 1203.13：零封与高光场次逐场维护，供休赛期「上赛季回顾」。
     零封只对防守位置/角色有意义（cleanSheet 已在 simMatch 里按
     DEF_CS_POSITIONS/ROLES + 出场 ≥60' 判定），进攻位置恒 false。 */
  if(m.cleanSheet) G.seasonCleanSheets=(G.seasonCleanSheets||0)+1;
  /* 高光场次 = 整季评分最高的那场。模拟玩家没看过任何一场比赛，
     回顾里能给他一个具体画面的只有这一场：对手、比分、他干了什么。
     同分取更早的那场（先达成的纪录更值得记住）。
     联赛轮次：simMatch 返回对象里没有 round 字段（只有杯赛在 settleCupMatch
     前被写入 cupId/cupName/cupRound），所以联赛场次由调用方在 m 上补
     m.round（见 applyWeekResult 的 roundIdx）。这里读不到就留 null，
     回顾面板会退化成「联赛」而不是编一个轮次。 */
  if(m.played && (!G.seasonBest || rt>G.seasonBest.rating)){
    G.seasonBest={
      rating:rt, opp:m.opp||'—', home:!!m.isHome,
      score:[m.score?m.score[0]:0,m.score?m.score[1]:0],
      goals:m.goals||0, assists:m.assists||0,
      tackles:m.tackles||0, minutes:m.minutes||0,
      motm:!!m.motm, cleanSheet:!!m.cleanSheet,
      cupId:m.cupId||null, cupName:m.cupName||null, cupRound:m.cupRound||null,
      round:m.round||null
    };
  }
}

/* 周结算：只负责记录比赛、写入体能、清空本周训练标记（状态系统已移除） */
function applyWeekResult(m, daysTrained){
  /* 1205.0 P2c：把 UI 的轮次指针同步进引擎权威字段。
     手动/自动/模拟/收官四条路径都经过这里，是唯一可靠的同步点
     （saveGame 只在部分路径调用，冬窗判定不能依赖它）。 */
  if(typeof viewRound==='number') G.viewRound=viewRound;
  if(m.played){
    /* 1203.13：先把联赛轮次挂到比赛对象上，recordMatch 里的「整季高光」
       才记得住这是第几轮（杯赛场次由 cups.js 挂 cupName/cupRound）。
       与下方 leaguePlayRound 用同一个 roundIdx，不会出现两张皮。 */
    if(typeof viewRound==='number' && !m.cupId) m.round=viewRound;
    recordMatch(m);
    G.perfAvg=(G.perfAvg>0)?perfAvgOf(G)*0.55+m.rating*0.45:m.rating;
    G.idleWeeks=0;
    /* 近 5 场评分窗：纯表现驱动定位的唯一依据（1202.7）。
       连续 3 场达标升一档（先发 6.5 / 核心 7.0）/ 连续 5 场 <6.0 降一档，变动后 3 轮冷却。 */
    if(!Array.isArray(G.lowStreakLog)) G.lowStreakLog=[];
    G.lowStreakLog.push(m.rating);
    if(G.lowStreakLog.length>ROLE_DOWN_STREAK) G.lowStreakLog.shift();
    if((G.roleChangeCd||0)>0) G.roleChangeCd--;
    checkRoleChange(G);   /* 变动写入 G.roleTalk，UI 结算后弹主教练谈话 */
  }else{
    G.idleWeeks=(G.idleWeeks||0)+1;
    if(G.perfAvg>0) G.perfAvg=perfAvgOf(G)*0.85+6.0*0.15;
    /* 1202.6：边缘球员已移除，三档定位都保证登场，
       旧「连续 3 周没登场给替补机会」的救济通道不再需要。 */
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

  /* 联赛：玩家这场用真实比分，其余 9 场由模型模拟，积分榜随之更新。
     1205.0c：伤缺观战（m.injured）的比分本来就是按「没有你」的基本盘
     掷出来的，直接传入即可 —— 与 leaguePlayRound 的 AI 路径同口径。 */
  if(G.league && m && typeof viewRound==='number'){
    const roundIdx=viewRound-1;
    if(roundIdx>=G.league.round) leaguePlayRound(G.league, roundIdx, m.score);
  }
  /* 1205.0c：本周踢完 → 推进球员伤病（在伤的减一周、按预算掷新伤）。
     必须排在 leaguePlayRound **之后**：新掷出的伤从下一周开始生效，
     本周比赛已经踢完。结果写 G.injuryNews（{fresh,recovered}），
     UI 读它弹一次队医报告/康复提示。stable 档整段跳过，零 RNG 消耗。 */
  if(G.league && typeof viewRound==='number'){
    const total=G.league.schedule?G.league.schedule.length:38;
    G.injuryNews=advancePlayerInjury(G,total-viewRound);
  }
  /* 1203 Phase C：杯赛 AI 半区后台推进。
     玩家已出局的杯赛仍要踢完（产生冠军 → 下季社区盾资格）。
     只推进「周次已到」的轮次；玩家还在签表里的轮次由杯赛路径结算，这里不碰。
     注意：绝不能走 leaguePlayRound —— 杯赛比分不进联赛积分榜。 */
  if(typeof viewRound==='number') cupAdvanceAI(viewRound,G);
  /* 1205.1 P3：教练/管理层/袖标的周推进。必须排在联赛结算之后 ——
     约谈判定读的是本轮入账后的真实名次。全程确定性，零 RNG。
     stable 档内部整段跳过（coachSystem:false）。
     注意：董事会预期名次的**季前锁定**在 genFixture 里（赛季真正开起点），
     不能放在这里 —— 第 1 轮结算时洗牌后的集团已生效，锁下来就是错的标尺。 */
  {
    const cw=advanceCoachWeek(G);
    if(cw.boardTalk) G.boardTalkPending=cw.boardTalk;
  }
  if(!G.month) initMonth();
  if(!G.seasonLog) initSeasonLog();
  G.month.days+=(typeof daysTrained==='number'?daysTrained:0);
  G.seasonLog.days+=(typeof daysTrained==='number'?daysTrained:0);
  /* 1205.13 M4：训练量的**周口径**。
     病因：模拟一律「专注比赛」（1203.21 定案，normalizeSimPlan 强制 focus），
     实测周均训练天数 天才 2.77 / 弃子 1.17 / 中流 1.11 —— 38 周里有
     12.8~37.0 周只练 1 天。玩家看到「模拟一季只涨 8 CA」时，界面只给
     一个「训练天数 42」的总数，看不出是体能把训练量吃掉了。
     这里累计「结算周数」与「低量周数（≤1 天）」，纯计数不改任何结算。
     旧档没有这两个字段 → 读侧一律 (x||0) 兜底， weeks=0 时不显示周均。 */
  {
    const d=(typeof daysTrained==='number'?daysTrained:0);
    G.month.weeks=(G.month.weeks||0)+1;
    G.seasonLog.weeks=(G.seasonLog.weeks||0)+1;
    if(d<=1){
      G.month.lowWeeks=(G.month.lowWeeks||0)+1;
      G.seasonLog.lowWeeks=(G.seasonLog.lowWeeks||0)+1;
    }
  }
  if(m.played){
    G.month.apps++;
    G.month.goals+=m.goals;
    G.month.assists+=m.assists;
    G.month.ratingSum+=m.rating;
    G.seasonLog.apps++;
    G.seasonLog.goals+=m.goals;
    G.seasonLog.assists+=m.assists;
    G.seasonLog.ratingSum+=m.rating;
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
  /* 赛季末：出一份「整季成长报告」（1~38 轮），不是只补最后两周。
     38 轮不是 4 的倍数，第 37/38 轮的训练与比赛走不到上面的月报结算，
     但赛季报告读的是整季累计（G.seasonLog），最后两轮自然包含在内。
     由 endSeason 在赛季结算（成绩单）之前弹出。
     用 G.league.round 判断（已结算轮次），不依赖 ui.js 的 fixtures。 */
  if(G.league && viewRound>=G.league.schedule.length){
    const rep=buildSeasonReport();
    if(rep && (rep.days>0||rep.apps>0||rep.growth.length)){
      rep.seasonTail=true;
      G.pendingReport=rep;
    }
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
    weeks:0, lowWeeks:0,         /* 1205.13 M4：结算周数 / 只练 ≤1 天的周数 */
    lvByTrain:0, lvByMatch:0,     /* 本月涨的等级里，训练 / 比赛 各贡献几级 */
    xpByTrain:0, xpByMatch:0,     /* 本月投入的经验量：来源占比以此为准（v1201.3） */
    snapshot:Object.assign({},G.attr),
    ca:calcCA(G)
  };
}

/* 整季成长累计：与 G.month 同一套口径，但整季不清零。
   赛季末的「赛季成长报告」读它，覆盖 1~38 轮全部训练与比赛
   （旧版只把最后两周打包成汇总，玩家看不到整季的成长全貌）。 */
function initSeasonLog(){
  if(!G) return;
  G.seasonLog={
    season:G.season,
    days:0, apps:0, goals:0, assists:0, ratingSum:0,
    weeks:0, lowWeeks:0,         /* 1205.13 M4：结算周数 / 只练 ≤1 天的周数 */
    xpByTrain:0, xpByMatch:0,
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
    /* 1205.13 M4：周均训练量口径（旧档无字段 → 0，前端不显示） */
    weeks:G.month.weeks||0, lowWeeks:G.month.lowWeeks||0,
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

/* 整季成长报告：读 G.seasonLog（整季累计，含最后两轮），
   字段形状与月报一致，前端 showMonthReport 共用同一套渲染。
   season 字段供归档标题使用（advanceSeason 后 G.season 已 +1）。 */
function buildSeasonReport(){
  if(!G) return null;
  if(!G.seasonLog) initSeasonLog();
  const S=G.seasonLog;
  const snap=S.snapshot||{};
  const growth=[];
  Object.keys(G.attr).forEach(k=>{
    const from=snap[k]||0, to=G.attr[k]||0;
    if(to!==from) growth.push({k, from, to, d:to-from});
  });
  growth.sort((a,b)=>b.d-a.d||(b.to-a.to));
  const xpTrain=S.xpByTrain||0, xpMatch=S.xpByMatch||0;
  const xpTotal=xpTrain+xpMatch;
  return {
    season:S.season||G.season,
    idx:0,
    fromRound:1,
    toRound:viewRound,
    days:S.days, apps:S.apps, goals:S.goals, assists:S.assists,
    /* 1205.13 M4：周均训练量口径（旧档无字段 → 0，前端不显示） */
    weeks:S.weeks||0, lowWeeks:S.lowWeeks||0,
    avg:S.apps?S.ratingSum/S.apps:0,
    growth,
    caFrom:S.ca, caTo:calcCA(G),
    up:growth.filter(g=>g.d>0).length,
    down:growth.filter(g=>g.d<0).length,
    xpTrain:Math.round(xpTrain), xpMatch:Math.round(xpMatch), xpTotal:Math.round(xpTotal),
    trainPct:xpTotal?Math.round(xpTrain/xpTotal*100):0,
    matchPct:xpTotal?Math.round(xpMatch/xpTotal*100):0
  };
}

/* 取出待展示的月报（取出后清空，避免重复弹） */
function takePendingReport(){
  if(!G||!G.pendingReport) return null;
  const r=G.pendingReport;
  G.pendingReport=null;
  return r;
}

/* ============================================================
   模拟赛季（度假模式）· 策略执行层
   ------------------------------------------------------------
   玩家在弹窗里定一份「预制目标」（simPlan），引擎从当前轮次
   自动跑到赛季结束。策略只接管「周循环」：
     · 训练：方向（平均=逐周轮换三线 / 偏重某线）× 体能档位
       （1203.10 三档重定义）
         全力     = 练满本周可练天数（普通周 5 / 双赛周 3）
         平衡     = 休息 1 天（普通周 4 / 双赛周 2）
         专注比赛 = 保持赛前 100% 体能的最大训练量（逐日反解）
       性质固定均衡（basic）。
     · 定位：1202.7 起纯表现驱动（checkRoleChange），模拟期间与手动
       完全同规则自动升降，不再有意愿选项；变动记入事件日志，
       结束时由 UI 汇总提示。
     · 半场：仅核心球员生效。固定三档偏好，或 adaptive=看比分
       （落后→tempo / 领先→cautious / 平局→normal）。
   赛季命运（升降级/转会/退役）仍由玩家亲手决定，模拟不接管。
   ============================================================ */
/* 1203.10：体能分配三档重定义（玩家原话）
     「全力：最多的训练日；平衡：休息1天；专注比赛：保持赛前100%体能的训练量」
   ------------------------------------------------------------
   旧版三档是「全力5天 / 平衡4天留60% / 养生2天留80%」——
   预留线（60/80）是拍脑袋的体能百分比，与「休息几天」没有直接关系，
   玩家看不懂旋钮到底在调什么。

   新版三档都锚定在**周日历**上，语义一眼可懂：
     · full（全力）    = 练满本周可练天数（普通周 5 / 双赛周 3）
     · balance（平衡） = 固定休息 1 天 → 普通周练 4 / 双赛周练 2
     · focus（专注比赛）= 逐日反解「开场体能仍 ≥100%」的最大训练量
   focus 档不再是固定天数：体能充裕时它可能练满，连轴转掉血后自动减天数，
   保证每场都满血开场 —— 这正是「专注比赛」的字面意思。

   SIM_FIT_RESERVE 只保留 focus 的 100% 目标线；full/balance 由天数直接决定。
   旧档的 rest（养生）迁移到 focus。 */
const SIM_FIT_RESERVE={full:0, balance:0, focus:100};
/* 每档休息天数（focus 不固定，靠体能反解）。
   双赛周可练日只有 3 个（周一二五），休息 1 天 → 练 2 天。 */
const SIM_FIT_REST_DAYS={full:0, balance:1};
const SIM_LINES=['tech','mind','body'];

/* ---------- 1203.1 关键战判定 ----------
   四类关键战（赛程打标 + 模拟赛季可在此停下）：
     ① 杯赛半决赛/决赛/四分之一决赛 —— 一场定生死
     ② 德比 —— 真实同城死敌（leagues.js DERBY_PAIRS）
     ③ 争冠/保级关键战 —— 第 30 轮起，玩家自己在争冠区/降级区
     ④ 升级区卡位战 —— 第 30 轮起，英冠及以下玩家自己在直升区边缘
   1203.3：关键战只看**玩家自己的处境**，不看对手 ——
   对手在保级/争冠与我无关，不能把对手的生死战算成我的关键战。
   区域口径与真实升降级线一致（前 3 升 / 后 3 降，见 advanceSeason）：
     争冠区 = 前 4（含第 4 追赶者）；保级区 = 后 4（含第 17 悬崖边）；
     升级区 = 前 4（前 3 直升 + 第 4 追赶者，仅 tier>1）。
   返回 null = 普通比赛；否则 {kind,label,desc}。
   只读判定，不掷骰、不改状态 —— 面板反复调用不会污染随机流。 */
function keyMatchOf(g){
  const gg=g||G;
  if(!gg||!gg.league) return null;
  const week=viewRound+1;
  /* ① 杯赛关键轮：本周待打的杯赛若是 1/4 决赛及以后 */
  const pend=cupPendingThisWeek(gg);
  if(pend&&!pend.bye){
    const def=CUP_DEFS[pend.cupId];
    const rd=def.rounds[pend.roundIdx];
    if(rd&&(rd.key==='f'||rd.key==='sf'||rd.key==='qf')){
      const label=rd.key==='f'?'杯赛决赛':rd.key==='sf'?'杯赛半决赛':'杯赛八强战';
      return {kind:'cup',label,desc:`${def.name}${rd.name} · 一场定生死`};
    }
  }
  /* 联赛对手信息 */
  const L=gg.league;
  if(viewRound>=L.schedule.length) return null;
  const pm=leaguePlayerMatch(L,viewRound);
  if(!pm) return null;
  const me=L.teams[L.clubIdx], op=L.teams[pm.oppIdx];
  if(!me||!op) return null;
  /* ② 德比 */
  if(isDerby(me.name,op.name)){
    return {kind:'derby',label:'德比战',desc:'同城死敌，整座城市的口水都押在这九十分钟里'};
  }
  /* ③④ 赛季末段的关键战（第 30 轮起才有意义）。
     只看玩家自己的名次：对手在哪个区不影响判定。 */
  if(week>=KEY_MATCH_WEEK){
    const sorted=leagueSort(L.teams);
    const posOf=t=>sorted.findIndex(x=>x.idx===t.idx)+1;
    const myPos=posOf(me), opPos=posOf(op);
    const N=L.teams.length;
    /* 争冠：玩家自己在前 4。低级别只有榜首报争冠（联赛冠军是真实荣誉），
       第 2~4 名报升级卡位 —— 那才是低级别球队真正的赛季目标。 */
    if(myPos<=4&&(L.tier===1||myPos===1)){
      return {kind:'title',label:'争冠关键战',desc:'争冠集团的直接对话，赢下来就把命运攥在自己手里'};
    }
    /* 升级区卡位：英冠及以下，玩家自己在第 2~4（前 3 直升 + 第 4 追赶） */
    if(L.tier>1&&myPos<=4){
      return {kind:'promo',label:'升级卡位战',desc:'直升区就在眼前，每一分都可能决定下赛季在哪踢球'};
    }
    /* 保级：玩家自己在后 4（后 3 降级 + 第 17 悬崖边）。
       最低级别（tier5）没有降级，不报保级关键战。 */
    if(myPos>N-4&&L.tier<5){
      return {kind:'releg',label:'保级关键战',desc:'降级区的生死战，输不起，也平不起'};
    }
  }
  return null;
}

/* 校验/归一化策略对象（弹窗与存档迁移共用）。
   1202.7：role（定位意愿）已移除，旧档里的 role 字段直接丢弃。
   1203.9：cup（杯赛态度）已移除 —— 杯赛出场一视同仁按球员定位，
   与联赛同一套规则，旧档里的 cup 字段直接丢弃。
   1203.21：fit（体能分配）选项对玩家关闭 —— 模拟一律「专注比赛」。
   玩家原话：「一旦不选择专注比赛就会导致关键战回来体能降到20多，
   根本恢复不上来。应该把体能分配这个模拟选项关了，默认就是专注比赛。
   玩家想要卡着体能更多训练就手动操作，算是一种奖励。」
   归一化层强制 fit='focus'：旧档的 full/balance/rest 一律迁移过来，
   引擎内部保留三档算法（手动玩法与测试仍可用），但模拟入口只走 focus。

   1205.0d：「关键战」扩成「关键事件」—— 除了关键战，遭遇伤病也算
   一件要玩家知道的大事。两个开关分开给：
     stop        关键战前停下（既有行为，默认关，尊重旧档选择）
     stopInjury  遭遇伤病时停下（新增，**默认开**）
   stopInjury 用 `p.stopInjury!==false` 而不是 `!!p.stopInjury`：
   旧档没有这个字段，必须迁移成「开」，否则老玩家升级后伤病照样
   一路模拟过去，等于新功能对他们不生效。 */
function normalizeSimPlan(p){
  p=p||{};
  return {
    line: (p.line==='avg'||SIM_LINES.indexOf(p.line)>=0)?p.line:'avg',
    fit:  'focus',
    half: (['normal','tempo','cautious','adaptive'].indexOf(p.half)>=0)?p.half:'normal',
    stop: !!p.stop,
    stopInjury: p.stopInjury!==false
  };
}

/* 本周训练方向：平均=按轮次轮换三线（确定性，不掷骰）；偏重=固定该线 */
function simTrainLine(plan, round){
  if(plan.line!=='avg') return plan.line;
  return SIM_LINES[round%SIM_LINES.length];
}

/* 本周训练天数（1203.10 三档重定义）
   ------------------------------------------------------------
     · full（全力）    = 练满本周可练天数（currentTrainCap：普通 5 / 双赛 3）
     · balance（平衡） = 可练天数 − 1（固定休息 1 天）
     · focus（专注比赛）= 逐日反解「联赛开场体能仍 ≥100%」的最大训练量
   focus 用 weekFitnessPreview 的按日账本（stopAt='league'）从高到低试，
   找到第一个开场仍满血的天数；体能已经不满时退回 1 天（最低训练量）。
   三档都钳在 [TRAIN_DAYS_MIN, currentTrainCap]，双赛周自动缩到 3。 */
function simTrainDays(plan, line){
  const cap=currentTrainCap(G);
  const module=findTrainModule(line,'basic');
  if(!module) return TRAIN_DAYS_MIN;
  /* 1203.11：揭幕周（社区盾）的比赛排在周六，本周没有联赛 ——
     focus 档要反解的是「揭幕战开场满血」，检查点必须跟着改成 cup，
     否则 stopAt='league' 在揭幕周日历里根本走不到，反解永远落空。 */
  const stopAt=(isDoubleWeekNow(G)||shieldPending(G))?'cup':'league';
  if(plan.fit==='focus'){
    /* 从高到低找「开场仍满血」的最大天数 */
    for(let d=cap;d>=TRAIN_DAYS_MIN;d--){
      const pv=weekFitnessPreview(module,d,{stopAt});
      if(pv && pv.afterPct>=SIM_FIT_RESERVE.focus) return d;
    }
    return TRAIN_DAYS_MIN;
  }
  const restDays=(plan.fit in SIM_FIT_REST_DAYS)?SIM_FIT_REST_DAYS[plan.fit]:1;
  return clamp(cap-restDays,TRAIN_DAYS_MIN,cap);
}

/* 1205.13 M4：模拟设置面板的训练量预告（「按当前体能，约练 X 天/周」）
   ------------------------------------------------------------
   病因：玩家勾「模拟一季」时不知道专注比赛档会把训练量压到多少。
   实测周均 天才 2.77 / 弃子 1.17 / 中流 1.11，落差极大且完全取决于
   开模拟那一刻的体能 —— 而这个前置条件此前一个字都没披露。
   ------------------------------------------------------------
   同源：直接调 simTrainDays（与模拟循环用的是同一个函数），
   不在 UI 里另写一份反解。零 RNG（weekFitnessPreview 是纯读账本）。
   注意这是**当周快照**，不是整季承诺：体能每周都在变，所以文案写
   「按当前体能」而不是「本季将练 X 天」。 */
function simTrainLoadHint(plan){
  if(!G) return null;
  const p=normalizeSimPlan(plan);
  const line=simTrainLine(p,typeof viewRound==='number'?viewRound:0);
  const days=simTrainDays(p,line);
  return {days,cap:currentTrainCap(G),line,
    double:isDoubleWeekNow(G),fitPct:fitPctOf(G,G.fitness)};
}

/* 半场战术偏好：非核心没有话语权，一律 normal。
   adaptive 看半场比分（我方在前）：落后压上 / 领先收着 / 平局维持。 */
function simHalfTactic(plan, halfScore){
  if(!G || G.roleId!=='key') return 'normal';
  if(plan.half!=='adaptive') return plan.half;
  const my=halfScore[0], opp=halfScore[1];
  return my<opp?'tempo':my>opp?'cautious':'normal';
}

/* 从半场 beats 提取续场种子（与 playMatch 同一套口径，供模拟复用） */
function simH1Seed(mT){
  const h1KeyTimes=[...new Set(mT.beats.filter(b=>b.type==='key'&&b.minute<=45).map(b=>b.minute))];
  const h1BgTimes=mT.beats.filter(b=>b.type==='bg'&&b.minute<=45)
    .map(b=>({minute:b.minute,side:b.side,near:!!b.near}));
  const halfBeat=mT.beats.find(b=>b.type==='halftime');
  const halfScore=(halfBeat&&halfBeat.score)||((()=>{const s=mT.beats.filter(b=>b.minute<=45&&b.score).pop();return s?s.score:[0,0];})());
  const h1EndRatingBeat=mT.beats.filter(b=>b.minute<=45&&typeof b.rating==='number').pop();
  const lastStatBeat=mT.beats.filter(b=>b.minute<=45&&typeof b.goals==='number').pop();
  const halfFit=(halfBeat&&typeof halfBeat.fit==='number')?halfBeat.fit:mT.fitBefore;
  return {h1KeyTimes,h1BgTimes,h1EndScore:halfScore,
    form:mT.form,
    /* 1205.17 C3：意外日程随种子带入续场（下半场不重掷，三版一致） */
    h1Incidents:(mT.incidents&&typeof mT.incidents==='object')
      ?{red:mT.incidents.red?{side:mT.incidents.red.side,minute:mT.incidents.red.minute}:null,
        ownGoal:mT.incidents.ownGoal?{side:mT.incidents.ownGoal.side,minute:mT.incidents.ownGoal.minute}:null}
      :{red:null,ownGoal:null},
    h1EndRating:h1EndRatingBeat?h1EndRatingBeat.rating:6.5,
    h1Stats:lastStatBeat?{goals:lastStatBeat.goals,assists:lastStatBeat.assists,
      keyPasses:lastStatBeat.keyPasses,tackles:lastStatBeat.tackles,
      concededPersonal:lastStatBeat.concededPersonal||0}:null,
    h1Fit:halfFit,
    h1Subbed:!!(mT.beats.find(b=>b.type==='sub'&&b.minute<=45)),
    h1SubMinute:(mT.beats.filter(b=>b.type==='sub'&&b.minute<=45).pop()||{}).minute||0};
}

/* 模拟一场比赛并按策略选版本：
   先跑 normal 全场版；核心且半场偏好≠normal 时，用 h1Seed 续踢对应
   战术版并拼接上半场（与 playMatch 的合并逻辑一致）。
   随机流：分支预生成前快照、生成后恢复，策略选择不污染后续序列。 */
function simMatchWithPlan(plan, opp, isHome){
  const mT=simMatch(G,opp,isHome,'normal');
  if(!mT || !Array.isArray(mT.beats) || !mT.played) return mT;
  const halfBeat=mT.beats.find(b=>b.type==='halftime');
  const halfScore=(halfBeat&&halfBeat.score)||[0,0];
  const tac=simHalfTactic(plan,halfScore);
  if(tac==='normal') return mT;
  const seed=simH1Seed(mT);
  const snap=(typeof G.rngState==='number')?G.rngState:0;
  const mAlt=simMatch(G,opp,isHome,tac,seed);
  G.rngState=snap;
  if(!mAlt || !Array.isArray(mAlt.beats)) return mT;
  const h1=mT.beats.filter(b=>b.minute<=45||b.type==='halftime'||b.type==='kickoff');
  const h2=mAlt.beats.filter(b=>b.minute>45&&b.type!=='halftime'&&b.type!=='kickoff');
  mAlt.beats=[...h1,...h2];
  /* 1205.17 C3：意外拍以合并后的 beats 为准回填（上半场的 incident 拍
     来自 mT，绝杀拍来自 mAlt —— 两段的 incidents 字段各自只知道自己
     那段，合并后必须重算，否则 m.incidents 与 m.beats 不一致）。 */
  const incBs=mAlt.beats.filter(b=>b.type==='incident');
  const incR=incBs.find(b=>b.kind==='red'), incO=incBs.find(b=>b.kind==='ownGoal'), incL=incBs.find(b=>b.kind==='lateWin');
  mAlt.incidents={
    red:incR?{side:incR.side,minute:incR.minute}:((mT.incidents&&mT.incidents.red)||null),
    ownGoal:incO?{side:incO.ogSide,minute:incO.minute}:((mT.incidents&&mT.incidents.ownGoal)||null),
    lateWin:incL?{side:incL.side,minute:incL.minute}:null
  };
  mAlt.incidentBeats=incBs;
  const ft=mAlt.beats.find(b=>b.type==='fulltime');
  if(ft){
    mAlt.score=[ft.score[0],ft.score[1]];
    mAlt.rating=ft.rating; mAlt.win=ft.win; mAlt.draw=ft.draw;
    mAlt.goals=ft.goals; mAlt.assists=ft.assists; mAlt.keyPasses=ft.keyPasses;
    mAlt.tackles=ft.tackles; mAlt.minutes=ft.minutes; mAlt.subbed=ft.subbed;
    mAlt.motm=ft.motm; mAlt.concededPersonal=ft.concededPersonal||0;
    mAlt.contribution=ft.contribution||mAlt.contribution;
  }
  return mAlt;
}

/* ---------- 声望与身价 ----------
   身价单位：万欧元（英乙轮换 20~60 万，英冠主力 800~2000 万，
   英超核心 3000~6000 万，顶级球星 8000 万+） */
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
  /* ------------------------------------------------------------
     1204.8 薪资合同化（用户反馈：「不重新签合同工资也自动上涨」）
     ------------------------------------------------------------
     旧实现每场比赛后都按身价重算 salary = 身价×0.08，再被 payCap 钳。
     后果实测（天才出身英甲起步，不签任何合同）：
       第 3 季起「周薪/顶薪」恒为 100% —— 身价一涨就自动顶到帽子，
       于是「要求续约加薪」永久无空间，1204.7 刚加的第四要求当场作废。
     真实世界里薪资是**合同数字**：不签新合同就不会变，涨薪只来自
     续约谈判、加薪要求、或转会。所以这里只算身价，**不再动 salary**。
     salary 的写入点收敛为四处（全部是「签了字」的时刻）：
       · newGame        起步合同（按出身级别定低起点，见 START_PAY）
       · acceptOffer    转会 / 续约报价
       · makeDemand     payrise 要求谈成
       · advanceSeason  随队升级的小幅跟涨（见 PROMOTE_PAY_MUL）
     marketSalary() 保留为「市场参考价」，只用于生成报价与 UI 对照，
     不直接写进合同。 */
  G_.marketSalary=marketSalary(G_);
  /* 合同薪资只做**天花板兜底**：降级后俱乐部给不起原薪水时下调
     （1204.4 的原始 bug：降到英冠还拿着英超 179k）。升级不在此处跟涨。 */
  const payCap=Math.min(SALARY_CEIL,clubTopPay(G_));
  if((G_.salary||0)>payCap) G_.salary=Math.round(payCap*10)/10;
}
/* 市场参考周薪（千欧/周）：身价 × 0.08，受俱乐部财力与硬顶钳制。
   这是「你现在值多少钱」，不是「你现在拿多少钱」—— 后者是合同数字。
   报价生成与 UI「市场参考」对照读它；合同薪资不由它自动决定。 */
function marketSalary(g){
  const gg=g||G;
  const payCap=Math.min(SALARY_CEIL,clubTopPay(gg));
  return Math.round(clamp((gg.marketValue||0)*0.08,0.8,payCap)*10)/10;
}
/* 1205.2 · 续约报价的加薪基准（第 6 问：合同年双收益）
   ------------------------------------------------------------
   用户实测：「合同年可能出现先要求续约涨薪，然后继续触发续约加薪的
   2 次收益」。链路是：
     ① 合同还剩 1 年时提「要求续约加薪」→ makeDemand 直接把 G.salary
        抬高 15%~25%（这是**签了字**的兑现，合理）；
     ② 这一季踢完 advanceSeason 里 contractYears-- 归零 → 母队递续约
        报价，基数取 max(市场价×0.9, G.salary×1.18) —— 而 G.salary
        已经是 ① 涨过的数字，于是同一份表现被计了第二次，
        实测复利 1.20×1.18 ≈ +41.6%，远超设计的单次幅度。

   修法：续约报价的「旧合同加价」分支改用**剔除加薪增量后的基准**。
   只扣「续约谈判那个休赛期」的加薪（即 demandLog 里 season === 当前
   season-1 的 granted payrise，因为此处 G_.season 已 ++），
   更早赛季谈成的加薪早已是合同既定部分，不该被扣。
   市场参考分支（marketSalary×0.9）**一个字不动** —— 它读的是身价，
   与合同数字无关，本来就不存在双计。

   为什么不是「合同年禁止提加薪」：那会砍掉一个合法玩法（用户要的是
   去掉重复收益，不是去掉选择）。玩家仍可在合同年谈加薪，只是母队
   随后的续约报价不会在那之上再叠一次 —— 两条路二选一，收益不叠加。

   零 RNG、纯函数，预览路径可反复调用。 */
function renewPayBase(g){
  const gg=g||G;
  if(!gg) return 0;
  const cur=gg.salary||0;
  /* 刚结束的赛季号：advanceSeason 里已 G_.season++，故减 1。
     其它调用点（预览/读档）若 season 未推进，减 1 会落到上一季，
     取不到记录 → 返回原值，行为与旧版一致，不会误扣。 */
  const lastSeason=(gg.season||1)-1;
  const gain=((gg.demandLog)||[])
    .filter(r=>r&&r.kind==='payrise'&&r.granted&&r.season===lastSeason)
    .reduce((s,r)=>s+(Number(r.gain)||0),0);
  if(!(gain>0)) return cur;
  /* 兜底：基准不得低于 0.8（全站合同下限），也不得高于现值 */
  return Math.max(0.8,Math.round((cur-gain)*10)/10);
}

/* ---------- 1205.0b 个人奖项结算（射手王 / 助攻王） ----------
   评选标准全部在 league.js 的 leagueAwardBoard（纯函数、零 RNG）。
   本函数只做三件事：取数 → 排名 → 归档进 G.awards 与生涯奖杯墙。

   为什么不给「金靴」发声望：声望已经由联赛排名与杯赛冠军驱动，
   个人奖项再加一份会让同一季的表现被计两次（与 seasonGrade 里
   「荣誉不参与打分」的既有口径一致）。奖项的价值是**被记住**，
   不是又一个数值杠杆 —— 所以只进荣誉墙、生涯页与退役报告。 */
const AWARD_DEFS=[
  { id:'topScorer', kind:'goals',   name:'射手王', short:'金靴',
    unit:'球', icon:'boot',
    rule:'联赛进球全联赛第一（杯赛不计），且出场达到联赛轮次的 60%' },
  { id:'topAssist', kind:'assists', name:'助攻王', short:'助攻王',
    unit:'次', icon:'assist',
    rule:'联赛助攻全联赛第一（杯赛不计），且出场达到联赛轮次的 60%' }
];
const AWARD_BY_ID={};
AWARD_DEFS.forEach(a=>{ AWARD_BY_ID[a.id]=a; });

/* 本季评选：返回 { topScorer:{...}|null, topAssist:{...}|null, board:{...} }
   夺魁项写进 G.awards（生涯荣誉档案），未夺魁只留榜单供 UI 展示「差多少」。
   零 RNG：可以在任何预览路径反复调用。 */
function settleSeasonAwards(g){
  const gg=g||G;
  if(!gg||!gg.league) return null;
  const S=gg.seasonStats||{};
  const board=leagueAwardBoard(gg.league,{
    name:gg.name, clubIdx:gg.clubIdx,
    goals:S.lgGoals||0, assists:S.lgAssists||0, apps:S.lgApps||0
  });
  const out={ board:{
    minApps:board.minApps, rounds:board.rounds,
    /* 榜单只留前 5 + 玩家那一行：存档不该背 42 行字符串 */
    goals:trimAwardBoard(board.goals), assists:trimAwardBoard(board.assists)
  } };
  AWARD_DEFS.forEach(def=>{
    const mine=awardMyRow(board,def.kind);
    const won=!!(mine&&mine.eligible&&mine.rank===1);
    const rec={
      id:def.id, season:gg.season, year:2026+gg.season-1,
      tier:gg.clubTier, club:myClubName(gg),
      value:mine?Math.round(mine.value):0,
      apps:mine?mine.apps:0,
      rank:mine?mine.rank:0,
      eligible:!!(mine&&mine.eligible),
      minApps:board.minApps,
      won,
      /* 榜首产量：没夺魁时 UI 要能说清「差几球」 */
      leader:board[def.kind].length?Math.round(board[def.kind][0].value):0,
      leaderClub:board[def.kind].length?board[def.kind][0].club:''
    };
    out[def.id]=rec;
    if(won){
      if(!Array.isArray(gg.awards)) gg.awards=[];
      /* 幂等：同一赛季同一奖项只记一次（读档重算不会重复入账） */
      if(!gg.awards.some(a=>a.season===rec.season&&a.id===rec.id)){
        gg.awards.push(rec);
      }
    }
  });
  return out;
}
/* 榜单瘦身：前 5 名 + 玩家那一行（若不在前 5）。 */
function trimAwardBoard(rows){
  const head=(rows||[]).slice(0,5);
  const mine=(rows||[]).find(r=>r.isPlayer);
  if(mine&&!head.some(r=>r.isPlayer)) head.push(mine);
  return head.map(r=>({
    name:r.name, club:r.club, clubIdx:r.clubIdx,
    value:Math.round(r.value), apps:r.apps, rank:r.rank,
    isPlayer:!!r.isPlayer, eligible:!!r.eligible
  }));
}
/* 生涯荣誉计数（供生涯页/退役报告/数据面板共用单一口径） */
function awardCount(g,id){
  const gg=g||G;
  if(!gg||!Array.isArray(gg.awards)) return 0;
  return gg.awards.filter(a=>a.id===id&&a.won).length;
}

/* ---------- 赛季推进 ----------
   1202.7：周期教练谈判已移除（coachNeeded/openCoachTalk/chooseRole 删除）。
   定位纯表现驱动，见 checkRoleChange；变动事件由 G.roleTalk 承载。 */

function advanceSeason(){
  const G_=G;
  /* 1205.0 P2c：进入休赛期 = 轮次归零、市场回到夏窗口径。
     全局 viewRound 是 UI 运行时指针（正常由 startSeason 归零），
     但引擎侧也可能被直接调用（模拟收官 / 测试 / 未来的自动推进），
     所以这里一并归零，保证「休赛期一定是夏窗」这条口径不依赖调用方。 */
  viewRound=0;
  G_.viewRound=0;
  /* 1202.5：转会新闻只属于「刚过去的这个休赛期」。进入结算即清掉，
     本休赛期没有续约/转会/租借就不会再有任何新闻弹出（用户要求）。 */
  G_.lastTransferNews=null;
  /* 1204.2：示好机会按休赛期重置（3 次），示好记录清空 */
  G_.approachesLeft=APPROACHES_PER_OFFSEASON;
  G_.approachLog=[];
  /* 1204.4：话语权要求机会按休赛期重置（1 次），本季尝试记录清空。
     年资的累加放在函数末尾（那时才知道这一季有没有留队）。 */
  G_.demandLeft=VOICE_DEMANDS_PER_OFFSEASON;
  G_.demandTried=[];
  /* 1205.0 P2c：冬窗标记随赛季重置（新赛季半程会再开一次） */
  G_.winterUsed=false;
  G_.midSeasonTransfer=0;
  const seasonSummary={
    season:G_.season, age:G_.age+1,
    club:myClubName(G_), tier:G_.clubTier,
    position:G_.position,   /* 赛季打分按位置分化贡献满额 */
    role:G_.fieldRoleId||null,   /* 1203.16：中场满额按角色细分（AM/box2box/DM） */
    /* 1203.23：满额随星级放宽需要知道赛季末星级（中场三角色 5★ ×1.5） */
    stars:caStars(calcCA(G_),G_.clubTier),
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
  /* 1205.3 方案 A：产量口径乘数的出场加权均值（recordMatch 逐场累积）。
     评级/兴趣传奇加成/话语权/薪资保底共用此字段把分母拉回同一量纲。
     没出场（apps=0）→ 1（评级本来就按 0 分走，不影响）；
     老存档无累积字段 → 1，旧口径逐比特不变。 */
  seasonSummary.gradeMul=(G_.seasonStats.apps>0&&(G_.seasonStats.gradeMulAcc||0)>0)
    ?Math.round(G_.seasonStats.gradeMulAcc/G_.seasonStats.apps*1000)/1000:1;
  seasonSummary.teamPts=G_.league?G_.league.teams[G_.clubIdx].pts:0;
  /* 1203 Phase C：杯赛战绩带入赛季总结（成绩单要显示杯赛走到哪一轮）。
     必须在 advanceSeason 重建签表之前取，否则读到的是下季的空签表。 */
  seasonSummary.cups=cupSeasonSummary(G_);
  seasonSummary.cupApps=G_.seasonStats.cupApps||0;
  seasonSummary.cupGoals=G_.seasonStats.cupGoals||0;
  seasonSummary.cupAssists=G_.seasonStats.cupAssists||0;
  /* 1203.13 休赛期「上赛季回顾」补齐快照。
     必须在 advanceSeason 清空 seasonStats 之前取（见本函数末尾），
     否则休赛期打开回顾时数据栏已经是一片 0。
     模拟赛季的玩家没看过任何一场比赛，他进休赛期只想知道四件事：
       我踢得怎么样 / 球队成了什么事 / 我变强了吗 / 值不值得再来一季
     所以这里除了基础数据，还要留「高光场次」和「赛季间成长」。 */
  seasonSummary.motm=G_.seasonStats.motm||0;
  seasonSummary.minutes=G_.seasonStats.minutes||0;
  seasonSummary.cleanSheets=G_.seasonCleanSheets||0;
  /* 高光场次：整季评分最高的那一场（模拟玩家唯一能记住的具体画面）。
     seasonBest 由 recordMatch 逐场维护，这里只做归档。 */
  if(G_.seasonBest) seasonSummary.best=G_.seasonBest;
  /* 赛季间成长：与上一季对比（首季没有上一季，留 null 让 UI 写「生涯首季」）。
     能力用星级而不是 CA 绝对值 —— 跨级别时 CA 没变但星级会掉，
     那正是玩家真实感受到的「升上来就不够看了」。 */
  {
    const prev=G_.history.length?G_.history[G_.history.length-1]:null;
    const caNow=calcCA(G_);
    seasonSummary.ca=caNow;
    seasonSummary.stars=caStars(caNow,G_.clubTier);
    seasonSummary.value=G_.marketValue;
    if(prev){
      seasonSummary.growth={
        stars:Math.round((seasonSummary.stars-(prev.stars!=null?prev.stars:seasonSummary.stars))*10)/10,
        ca:caNow-(prev.ca!=null?prev.ca:caNow),
        rating:Math.round(((seasonSummary.avgRating||0)-(prev.avgRating||0))*10)/10,
        goals:(seasonSummary.goals||0)-(prev.goals||0),
        assists:(seasonSummary.assists||0)-(prev.assists||0),
        /* 防守位置的产量看关键防守，不是进球（中卫一季 0 球是正常的，
           拿进球做同比等于告诉他「你退步了」）。老存档没存 tackles 就留 null。 */
        tackles:(typeof prev.tackles==='number')
          ?(seasonSummary.tackles||0)-prev.tackles:null,
        /* 上一季的能力星级是「上季所属级别」下的星级，跨级别要说明 */
        tierChanged:prev.tier!==G_.clubTier
      };
    }else{
      seasonSummary.growth=null;
    }
  }
  G_.history.push(seasonSummary);
  /* 1205.8 N5：成熟期突破结算（中流砥柱专属，零 RNG）。
     必须放在 history.push 之后、age++ 之前 —— 判定用的是**本季**年龄
     （24~26 窗口）与本季评级；抬的是 potential 上限，不改属性，
     所以天才/弃子与未达门槛的赛季逐比特不变。 */
  {
    const mb=settleMaturityBreak(G_,seasonSummary);
    if(mb) seasonSummary.maturityBreak=mb;
  }
  /* 生涯数据已在每场比赛后同步（recordMatch），此处不再重复累加 */
  G_.careerStats.seasons=G_.history.length;

  const ca=calcCA(G_);
  /* 球队排名：按球队档位基准 ± 浮动，你的发挥是唯一变量（±3）。
     playerImpact = 你的赛季表现换算成排名偏移（好 → 上移，差 → 下移） */
  /* 排名直接取积分榜（联赛已经踢完 38 轮） */
  let standing=G_.league?leaguePos(G_.league,G_.clubIdx):10;
  standing=clamp(standing,1,20);
  /* 你所属档位的球队不降级则 17/18 名由力争保级档随机一家承担 */
  seasonSummary.standing=standing;
  /* 1205.0b：个人奖项评选（射手王 / 助攻王）。
     必须在 standing 之后、升降级与联赛重建之前 —— 此刻 league.teams[].gf
     还是本季踢完的真实赛果，晚一步就读到下季的空表了。
     leagueAwardBoard 是纯函数（零 rnd），stable 档 RNG 序列逐比特不变。 */
  seasonSummary.awards=settleSeasonAwards(G_);
  if(standing===1){
    /* 1205.0b：联赛奖杯补分组键 kind/tier —— 冠军室要按赛事聚合计数，
       只有 name 字符串无法可靠分组（级别名是英文，且老档可能手改）。 */
    const trophy={year:2026+G_.season-1, name:tierName(G_.clubTier)+'冠军',
      kind:'league', tier:G_.clubTier};
    G_.trophies.push(trophy);
    G_.rep=clamp(G_.rep+8+ri(0,6),0,100);
    /* 1203 Phase C：双冠王 —— 同季联赛冠军 + 任一国内杯赛冠军。
       杯赛夺冠时置了 cupDoublePending，这里联赛也夺冠才成立。 */
    if(G_.cupDoublePending && !G_.achievements.cup_double){
      G_.achievements.cup_double=true;
      if(!Array.isArray(G_.pendingCupAchv)) G_.pendingCupAchv=[];
      const d=ACHIEVEMENTS.find(a=>a.id==='cup_double');
      if(d) G_.pendingCupAchv.push(d);
    }
  } else if(standing<=3) G_.rep=clamp(G_.rep+4,0,100);
  else G_.rep=clamp(G_.rep+1,0,100);
  G_.cupDoublePending=false;
  /* 杯赛归档：本季各项冠军 + 玩家走到哪一轮（下季社区盾资格要读它） */
  cupArchiveSeason(G_);

  /* 命运结算（1202.6：租借已移除，全部走转会）：
     升降级直接由积分榜名次决定：前 3 升、后 3 降。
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
  /* 1204.3：命运事件（挂牌出售/上级求购）随被动报价市场一并移除 ——
     升降级由积分榜决定，去留由玩家主动示好决定，不再有系统塞来的报价。 */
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
  /* 1204.4：补强班底的自然流失必须在联赛重建**之前**结算 ——
     人会老、会被卖，买来的阵容不会永久保值（每季 −REINFORCE_DECAY 点，下限 0）。
     所以「一直要求补强」是持续投入，不是一次性买断。
     战术倾斜只覆盖一季：新赛季回到常规战术（想再要就得再提要求）。 */
  if((G_.clubBoost||0)>0) G_.clubBoost=Math.max(0,G_.clubBoost-REINFORCE_DECAY);
  G_.tacticsTilt=false;
  /* 1205.0 P2a：班底漂移在联赛重建**之前**推进一季。
     升降级换了联赛池子（另一批人）→ 偏移清零重来；留级则均值回归+随机游走。
     stable 档 advanceSquadDrift 内部整段跳过，一次 rnd() 都不消耗。 */
  if(seasonSummary.promoted||seasonSummary.relegated) resetSquadShift(G_);
  else advanceSquadDrift(G_);
  /* 1205.0c：新赛季伤病状态与预算重置（上季的伤不该带进新赛季；
     跨季康复由队医在休赛期完成 —— 新赛季满血开打）。
     1205.2：预算改为**季初掷配额**（drama 0/1/2，brutal 仍 2.8）。
     stable 走 resetInjuryQuota 的 injuryEvents:false 分支，零 RNG。 */
  G_.playerInjury=null; resetInjuryQuota(G_);
  G_.injuryNews=null;
  G_.league=createLeague(G_.clubTier, G_.clubIdx, groupRanks, calcCA(G_), seasonSummary.promoted,
    G_.clubName, G_.clubCrestKey, G_.clubBoost||0, G_.squadShift||null, narrativeCfg(G_).tierGapMul||1);
  const myName=G_.clubName||clubName(G_.clubTier,G_.clubIdx);
  G_.clubName=myName;
  /* 老档没有 clubCrestKey：用升级前的旧键兜底（migrateSave 已补），
     再没有就按当前池位锁一个 —— 之后不再变 */
  if(!G_.clubCrestKey) G_.clubCrestKey=G_.clubTier+'-'+G_.clubIdx;
  if(G_.league.teams[G_.clubIdx]){
    G_.league.teams[G_.clubIdx].name=myName;
    G_.league.teams[G_.clubIdx].ca=Math.round(calcCA(G_)*0.95);
  }
  /* 1204.4：薪资天花板必须按**新**俱乐部的财力重算。
     踩过的坑：updateValue 只在每场比赛后调用，用的是当时的 clubTier；
     赛季结算里升降级改了级别却不重算薪水，于是出现「降级到英冠、
     周薪还停在英超的 179k（超出该级顶薪 110k）」—— 话语权薪资分
     直接满分，小球队给不起高薪这条设计当场失效。
     这里在联赛重建之后补一次 updateValue：级别/档位/集团都已落定，
     payCap 取的就是新东家的顶薪。身价同步按新级别曝光系数重估。 */
  /* 1204.8 随队升级：工资帽大涨，但合同只小幅跟涨（×1.12）。
     ------------------------------------------------------------
     真实世界里升级后俱乐部转播分成翻几倍、工资帽 ×3.4，可球员合同是
     签字时定死的，不会自动跟着翻。这个落差正是「要求加薪，否则就转会」
     的动机来源。旧实现按新级别身价重算薪资（×2.4）直接追平帽子，
     落差消失、加薪要求作废（用户实测反馈）。
     降级不反向扣（合同受保护），超出新帽子的部分由 updateValue 兜底下调。 */
  if(seasonSummary.promoted){
    const cap=Math.min(SALARY_CEIL,clubTopPay(G_));
    G_.salary=Math.round(clamp((G_.salary||0)*PROMOTE_PAY_MUL,0.8,cap)*10)/10;
  }
  /* 1204.8 合同保底：先按新级别重估身价与市场价，再把合同托向市场价，
     比例与单季步长**按上季评级分档**（1204.8c，见 PAY_FLOOR_BY_GRADE）：
     S 赛季托向 70%（单季最多 ×1.75），平庸赛季仍是 35% / ×1.25。
     这样「爆炸发挥」当季就兑现成合同数字，薪资地位分随之跳升，
     不再出现「低薪→低话语权→提不了加薪→永远低薪」的死循环。
     只上托不下调（降级由 updateValue 的帽子兜底负责）。 */
  updateValue(G_);
  {
    const cap=Math.min(SALARY_CEIL,clubTopPay(G_));
    const pf=payFloorOfGrade(seasonSummary);
    const floor=Math.round(clamp((G_.marketSalary||0)*pf.ratio,0.8,cap)*10)/10;
    const step=Math.round((G_.salary||0)*pf.step*10)/10;
    if((G_.salary||0)<floor) G_.salary=Math.min(floor,step);
  }
  /* 1203 Phase C：新赛季重建杯赛签表。
     必须在联赛重建之后（签表读玩家队的真实攻防），
     且 cupArchiveSeason 已把上季冠军存进 cupHistory（社区盾资格要读）。 */
  G_.cupLog=[];
  initCups(G_);
  /* 1205.19 C1：把「本季名次是否换来下季欧战席位」写进赛季总结。
     必须在 initCups 之后（读新建的 euro 签表，判定同源不复制第二份），
     且在 announceEuroQualify 之前/之后都可（两者读同一份状态）。
     成绩单「球队动向」与休赛期封面据此改写文案 —— 手造 summary
     （老测试输入，无此字段）走旧分支，M5 文案锁不受影响。 */
  seasonSummary.euroQualified=!!(G_.cups&&G_.cups.euro&&G_.cups.euro.involved);
  /* 1205.19 C1：欧战资格播报。必须在 initCups **之后**（读新建的签表
     判定本届有无资格）、cupArchiveSeason 之后（读上季 cupHistory.euro
     判断「上季是否打过」）。零 RNG，stable 整段跳过。 */
  announceEuroQualify(G_);
  /* 1203.11：新赛季揭幕战（社区盾）重新待踢 */
  G_.shieldDone=false;
  G_.doubleWeekCache=-1; G_.doubleWeekValue=false;
  G_.cupRecoveredRound=-1; G_.weekFitPlan=null;
  /* 1204.6：随队升降级仍是同一家俱乐部 —— 队名、队徽、球迷都不变，
     只是换了联赛池子，不再标记 newClub。旧版把升降级当「换了俱乐部
     实体」，在五级金字塔世界里几乎每季触发，「一人一城」永远达不成。
     newClub 今后只由 acceptOffer 的永久转会写入（真正的换队）。 */

  G_.age++; G_.season++;
  /* 新赛季联赛平均水平小幅波动 ±3%（大幅波动会让星级乱跳） */
  G_.seasonMeanMul=0.97+rnd()*0.06;
  G_.seasonStats={apps:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0,cupApps:0,cupGoals:0,cupAssists:0,gradeMulAcc:0};
  /* 1203.13：回顾用的逐场累计也随赛季清零（快照已存进 history） */
  G_.seasonCleanSheets=0; G_.seasonBest=null;
  G_.fitness=fitMax(G_); G_.month=1; G_.roundTrained=-1;
  /* 新赛季（1202.7）：定位保留 —— 你没换队，地位不重置。
     近 5 场评分窗与冷却清零，新赛季从头攒表现。 */
  G_.lowStreakLog=[]; G_.roleChangeCd=0; G_.roleTalk=null;
  refreshRole(G_);
  /* 1205.1 P3：教练任期推进 / 管理层目标结算 / 必要时换帅 + 定位重评。
     必须排在 refreshRole **之后** —— 换帅的定位重评要覆盖「跨季保留定位」。
     注意 seasonSummary.standing 上面已写入（真实积分榜名次）。
     stable 档内部整段跳过，一次 rnd() 都不消耗。 */
  {
    const cs=advanceCoachSeason(G_,seasonSummary);
    if(cs.sacked&&Array.isArray(G_.pendingCoachNews)){
      /* 换帅消息已在 advanceCoachSeason 内入队，这里只兜底标记 */
      G_.coachChanged=true;
    }
  }
  G_.promotedThisSeason=false; G_.relegatedThisSeason=false;
  G_.trainPlan=null; G_.planRound=-1; G_.pendingReport=null;
  /* 模拟赛季策略只覆盖一季：赛季推进后清空，下季回到手动 */
  G_.simPlan=null;
  initMonth();
  initSeasonLog();
  /* 休赛期：彻底休整 */

  /* 赛季末自然退化（1203 五阶段）：31~33 每季掉 1 点（身体优先），
     34~38 每季掉 1~2 点且核心属性也开始下滑。
     精神线最抗老：决断/镇定/站位在 34 岁前不掉。 */
  if(G_.age>=31){
    const fast=G_.age>=34;
    const decay=fast?ri(1,2):1;
    const keys=ATTRS_BY_POS[G_.position]||ATTRS_BY_POS['中场'];
    const core=POS_CORE_ATTR[G_.position];
    const body=keys.filter(k=>ATTR_DOMAIN[k]==='body'&&k!==core&&G_.attr[k]>1);
    const other=keys.filter(k=>ATTR_DOMAIN[k]!=='body'&&k!==core&&G_.attr[k]>1);
    const pool=body.length&&(rnd()<0.65||!other.length)?body:other;
    if(pool.length){
      const k=pick(pool);
      G_.attr[k]=clamp(G_.attr[k]-decay,1,20); G_.xp[k]=0;
    }
    /* 34+：核心属性也开始掉（45% 概率），但精神核心（决断/镇定）豁免到 36 */
    if(fast && core && rnd()<0.45){
      const mindCore=ATTR_DOMAIN[core]==='mind';
      if(!mindCore || G_.age>=36){
        G_.attr[core]=clamp(G_.attr[core]-1,1,20); G_.xp[core]=0;
      }
    }
  }
  /* 强制退役（v1202.9）：门槛从 32 岁放宽到 36 岁。
     36~37 岁每季 50%，38 岁 80%，39 岁起 95% —— 想多踢两年可以，
     但不会无限踢下去。主动退役不设年龄下限（UI 层已放开）。 */
  if(G_.age>=36){
    const rp = G_.age>=39?0.95 : G_.age>=38?0.8 : 0.5;
    if(rnd()<rp){
      /* 1204.4：退役也要结算一季 EFFECT 的失效 —— 否则强制退役这条
         提前 return 会绕过下面的清理，存档里留下「已退役但倾斜仍生效 /
         补强点数不流失」的脏状态（读档回看荣誉墙时数值对不上）。 */
      if((G_.clubBoost||0)>0) G_.clubBoost=Math.max(0,G_.clubBoost-REINFORCE_DECAY);
      G_.tacticsTilt=false;
      retire(G_);
      return {retired:true, summary:seasonSummary};
    }
  }
  G_.contractYears--;
  /* 1204.3：被动报价市场整体移除 —— 签约改主动项（1204.2 兴趣值系统）。
     旧版在这里按「命运事件 > 荣誉求购 > 到期市场 > 表现画像」生成最多
     10 家外部报价；现在转会通道只有玩家主动示好（approachClub），
     球队不再不问自来的递报价。结算时清空旧报价，休赛期从零开始。
     唯一保留的被动合同：到期时母队的续约报价（定位原样保留）。 */
  G_.offers=[];
  if(G_.contractYears<=0){
    const bandName=BAND_LABEL[bandOf(G_.clubTier,G_.clubIdx)]||'中游';
    const curRole=ROLE_ORDER.indexOf(G_.roleId)>=0?G_.roleId:'squad';
    G_.offers.unshift({
      kind:'renew',
      club:G_.clubName||clubName(G_.clubTier,G_.clubIdx),
      tier:G_.clubTier, clubIdx:G_.clubIdx, band:bandName,
      role:ROLE_PLAN[curRole].name,
      /* 1204.8：续约报价参考**市场价**而不是旧合同 ×1.18。
         薪资合同化后旧合同长期低于市场价，按旧合同加价会让续约永远
         追不上身价（也失去「续约是涨薪主渠道」的意义）。
         取「市场参考 ×0.9」与「旧合同 ×1.18」的较大值，再受帽子钳制：
         俱乐部愿意按市价留人，但会先压一档（谈判余地留给加薪要求）。
         1205.2（第 6 问）：旧合同分支的基数改走 renewPayBase —— 剔除
         上一季「要求续约加薪」已兑现的增量，避免同一份表现被计两次
         （合同年先谈加薪 +15~25%，续约再 ×1.18 ≈ 复利 +41.6%）。
         市场参考分支不动：它读身价，与合同数字无关，本就不双计。 */
      salary:Math.round(clamp(
        Math.max((G_.marketSalary||marketSalary(G_))*0.9,renewPayBase(G_)*1.18),
        0.8,Math.min(SALARY_CEIL,clubTopPay(G_)))*10)/10,
      years:ri(2,3), fee:0, renew:true
    });
  }
  /* 1204.4 话语权结算（用户定案：「首先要留队，其次得薪资高」）
     ------------------------------------------------------------
     放在函数最末尾：此刻升降级、联赛重建、history 归档都已完成，
     才知道这一季到底有没有留在同一支球队。
     · 留队（没转会）→ 年资 +1，封顶 5 季；
     · 随队升降级 → 仍是同一家俱乐部（队名/队徽不变），年资保留。
       1204.6 修正：旧版把升降级当换实体清零，金字塔世界里升降级频繁，
       年资几乎攒不满 —— 用户反馈「年限几乎难以达到满值」的根因。
     · 永久转会 → 俱乐部真的换了，年资清零（acceptOffer 已即时清零，
       这里按 transferHistory 再兜一次）。
       这与「一人一城」成就的判定同源，口径一致。
     话语权本身不存字段 —— 它是 salary/年资/上季表现的**派生值**
     （voiceScore 现算），所以涨薪、留队、踢得好都会立刻反映出来。
     全程确定性，零 RNG 消耗。 */
  const stayedClub=!seasonSummary.newClub
    && !(G_.transferHistory||[]).some(t=>t.season===seasonSummary.season);
  if(stayedClub){
    G_.tenureSeasons=Math.min(VOICE_TENURE_MAX/VOICE_TENURE_PER_SEASON,(G_.tenureSeasons||0)+1);
  }else{
    G_.tenureSeasons=0;
    /* 1204.8：转会即换合同 —— acceptOffer 已写入新东家的 o.salary，
       这里不再需要清倍率（薪资合同化后没有倍率字段）。 */
  }
  /* 1205.1 P3：袖标的年资门槛要在年资 +1 **之后**再核一次。
     advanceCoachSeason 跑在函数中段（那时年资还是旧值），
     刚好熬满第 3 季的球员会被误判「年资断档」而摘掉袖标。
     这里补一次确定性复核：不够资格就摘（年资断档/掉出核心）。
     授予不在这里做 —— 袖标是赛季中教练按近况给的（advanceCoachWeek），
     休赛期不凭空发；熬满年资的球员下季第 1 轮达标即授予。零 RNG。 */
  if(narrativeCfg(G_).coachSystem){
    const keep=(G_.tenureSeasons||0)>=CAPTAIN_TENURE_MIN&&G_.roleId==='key';
    if(!keep&&G_.captain){
      G_.captain=null;
      if(!Array.isArray(G_.pendingCoachNews)) G_.pendingCoachNews=[];
      G_.pendingCoachNews.push({kind:'captainOff',season:seasonSummary.season,round:0});
    }
  }else G_.captain=null;
  /* 战术倾斜与补强流失已在联赛重建前结算（见上文），此处不再重复扣。 */
  seasonSummary.voice=voiceScore(G_);
  seasonSummary.tenureSeasons=G_.tenureSeasons;
  seasonSummary.captain=isCaptain(G_);
  return {retired:false, summary:seasonSummary};
}

/* ============================================================
   1205.14 A1：退役评级重定标（owner 裁决 c5，定标见
   tools/_probe-a1-120514.js，样本 _a1-samples-120514.json）
   ------------------------------------------------------------
   旧公式病因（v14 检视 R1，18 份真实整生涯实测）：
     ca×3.5 + apps×0.4 两项就给出 ~980 的底分（CA 均值 200×3.5=700，
     出场 700 场×0.4=280），而 S 门槛只有 260 —— 只要正常踢到退役
     人人都是 S（实测 18/18 全 S，score 区间 [1011,1297]）。
     「长寿」被当成「传奇」，奖杯/进球/S 赛季反而成了零头。
   重定标三原则：
     ① 底分降权：能力用 min(退役CA, 巅峰CA)×1.0 —— 巅峰是「你曾达到
        的高度」，退役 CA 是「你最后剩下多少」，取低不奖励带病长寿；
        出场不再按场次计价，改按「有效赛季」(单季 apps≥20)×6 ——
        混出场数的长寿不再白拿分，稳定主力赛季才是 longevity。
     ② 表现升权：进球 min(goals,500)×0.7；冠军按级别加权
        （英超 30 ≫ 全国联赛 4，真实足球里冠军不等价）×1.2；
        S 级赛季×20、个人荣誉×12。
     ③ 声望×0.5 收尾（rep 已在 1205.5 接入转会兴趣，这里只作生涯注脚）。
   门槛 S1000/A700/B450/C270：18 样本分布 S5/A4/B7/C2/D0（≥3 档、S≤1/3），
   构造样本 躺平 305=C / 边缘 374=C / 中间 571=B / 准传奇 949=A / 传奇 1131=S。
   本函数零 RNG、纯读输入 —— 评级只在退役时算，不碰模拟流，
   整生涯逐比特不变（p6-120514 守卫锁）。 */
const LEGACY_CA_K=1.0;            /* 能力分量：min(退役CA,巅峰CA) */
const LEGACY_EFF_K=6;             /* 有效赛季分量：单季 apps≥20 记 1 季 */
const LEGACY_EFF_APPS=20;         /* 「有效赛季」出场门槛 */
const LEGACY_GOAL_CAP=500;        /* 进球计价封顶（防刷低级别进球） */
const LEGACY_GOAL_K=0.7;
const LEGACY_TROPHY_MUL=1.2;      /* 冠军分量总倍率 */
const LEGACY_LEAGUE_PTS={1:30,2:18,3:10,4:6,5:4};   /* 联赛冠军按级别 */
const LEGACY_CUP_PTS={fa:12,lc:8,shield:3};         /* 杯赛冠军按分量 */
const LEGACY_S_K=20;              /* S 级赛季分量 */
const LEGACY_AWARD_K=12;          /* 个人荣誉分量 */
const LEGACY_REP_K=0.5;           /* 声望分量 */
const LEGACY_TH={S:1000,A:700,B:450,C:270};
const LEGACY_GRADE_NAME={S:'S 传奇巨星',A:'A 金球候选',B:'B 知名球星',C:'C 主力球员',D:'D 平凡生涯'};
/* 冠军级别加权：联赛按 tier 查表；杯赛按 cup 查表；
   未知 kind（老档迁移出的 'other'）给保底 4 分 —— 不猜测、不丢奖杯。 */
function legacyTrophyPts(t){
  if(!t||typeof t!=='object') return 0;
  if(t.kind==='league') return LEGACY_LEAGUE_PTS[t.tier]||4;
  if(t.kind==='cup') return LEGACY_CUP_PTS[t.cup]||6;
  return 4;
}
/* 纯函数：输入快照 → {score, parts, grade}。
   parts 是**原始浮点分量**（披露层负责取整展示），score 由原始分量
   求和后一次取整 —— 与定标探针 scoreOf 完全同式，避免「先取整再相加」
   引入 ±3 分的口径漂移（准传奇距 S 门槛只有 51 分余量，漂不起）。
   ca/peakCA 缺省时互兜底（老档 history 可能无 ca 字段）。 */
function legacyScoreOf(s){
  const caNow=(typeof s.ca==='number')?s.ca:0;
  const peak=(typeof s.peakCA==='number')?s.peakCA:caNow;
  const ca=Math.min(caNow,peak);
  const hist=Array.isArray(s.hist)?s.hist:[];
  const eff=hist.filter(h=>h&&(h.apps||0)>=LEGACY_EFF_APPS).length;
  const goals=Math.min(s.goals||0,LEGACY_GOAL_CAP);
  const trophies=(Array.isArray(s.trophies)?s.trophies:[])
    .reduce((a,t)=>a+legacyTrophyPts(t),0);
  const parts={
    ca:ca*LEGACY_CA_K,
    eff:eff*LEGACY_EFF_K,
    goals:goals*LEGACY_GOAL_K,
    trophies:trophies*LEGACY_TROPHY_MUL,
    s:(s.sSeasons||0)*LEGACY_S_K,
    awards:(s.awards||0)*LEGACY_AWARD_K,
    rep:(s.rep||0)*LEGACY_REP_K
  };
  const raw=parts.ca+parts.eff+parts.goals+parts.trophies+parts.s+parts.awards+parts.rep;
  const score=Math.round(raw);
  const grade=score>=LEGACY_TH.S?'S':score>=LEGACY_TH.A?'A':score>=LEGACY_TH.B?'B':score>=LEGACY_TH.C?'C':'D';
  return {score,parts,grade};
}
function retire(G_){
  G_.retired=true;
  G_.careerStats.seasons=G_.history.length;
  /* 巅峰 CA：history 逐季归档 ca（1203.13 起），老档缺字段 → 用退役 CA 兜底 */
  const peakCA=Math.max.apply(null,G_.history.map(h=>h.ca||0).concat([calcCA(G_)]));
  /* sSeasons 先算：既是公式输入，也是 legend 成就的判据（口径不变） */
  const sSeasons=G_.history.filter(h=>isSGradeSeason(h)).length;
  const r=legacyScoreOf({
    ca:calcCA(G_),peakCA,
    goals:G_.careerStats.goals,rep:G_.rep,
    trophies:G_.trophies,sSeasons,
    awards:(G_.awards||[]).length,
    hist:G_.history
  });
  G_.legacy={score:r.score,grade:LEGACY_GRADE_NAME[r.grade],parts:r.parts};
  /* 传奇退役成就：统计获得 S 级评价的赛季数（>5 个赛季）。
     1203.16：改用 seasonGradeScore 同口径（旧版 seasonRating>=7.3
     在本作标尺下几乎不可达，且与成绩单 S 判定两张皮）。
     老存档 summary 缺 impact/role 时自然回退，不会误判。 */
  G_.legacy.sSeasons=sSeasons;
}

/* 赛季表现画像（1202.5；1204.3 起只服务兴趣值的表现声望分量）。
   本作评分标尺偏严（赛季场均中位 ≈5.9~6.4）：
     hot  = 出场 ≥5 且场均 ≥6.4   → 声望分量 +4
     cold = 出场 <5 或场均 <5.9   → 声望分量 -4
     warm = 其余                  → 不加不减
   没踢过球（apps=0）不算 cold 也不算 hot：市场只按能力（CA/身价）估价。 */
function marketForm(s){
  const apps=(s&&s.apps)||0, avg=(s&&s.avgRating)||0;
  if(apps>=5 && avg>=6.4) return 'hot';
  if(apps>0 && (apps<5 || avg<5.9)) return 'cold';
  return 'warm';
}

/* 赛季评级得分（与成绩单 seasonGrade 同口径：贡献 40% + 场均评分 60%，
   不含荣誉/出场）。满额表 GRADE_TARGET 在 data.js，全站单一来源。
   S ≥0.82 / A ≥0.64 / B ≥0.45 / C ≥0.26 / 其余 D。

   1203 Phase C：杯赛让一季最多踢到 48 场（38 联赛 + 10 杯赛）。
   GRADE_TARGET 是按「38 场联赛」标定的，若直接用总贡献除以它，
   杯赛走得远的球队会白拿评级 —— 评级衡量的是「每场踢得多好」，
   不是「踢了多少场」。所以出场超过 38 场时把贡献折算回 38 场基准。
   出场 ≤38 场（含轮换/轮休导致的少出场）保持原口径不变，
   既有回归基线与低出场赛季的判定完全不受影响。 */
function seasonGradeScore(s){
  if(!s || s.apps===0) return 0;
  /* 1203.23：中场三角色（AM/box2box/DM）满额随星级放宽 ——
     5★ ×1.5（t³ 门控，4.5★ ×1.21 / 3.5★ 几乎不动）。
     用户定标前腰 10+20 后，5★ 中场的产出期望远高于 1203.16 的满额
     （AM 52 是按「6 球 10 助」定的）；不放宽则 S 批发（实测 8/8）。
     其他位置满额不动：前锋 35+10 的 impact 本就该拿 S（球王赛季）。
     老存档 summary 无 stars → 按 4★ 兜底（×1.03，几乎无影响）。 */
  const midRole=['AM','box2box','DM'].indexOf(s.role)>=0;
  const tG=clamp(((s.stars||4)-3)/2,0,1);
  /* 1205.3 方案 A：分母乘 gradeMul（级别产量闸门 × 年轻折扣的出场加权
     均值，advanceSeason 归档）。英超成年恒 1 → 旧口径逐比特不变；
     老存档无 gradeMul → gradeMulOf 兜底 1。中场星级放宽系数保持不动。 */
  const tgt=gradeTargetOf(s).impact*gradeMulOf(s)*(midRole?(1+0.5*tG*tG*tG):1);
  const apps=s.apps||0;
  const impact=(apps>38)?(s.impact||0)*38/apps:(s.impact||0);
  const impScore=clamp(Math.max(0,impact)/tgt,0,1);
  /* 1203.16：评分分满额 7.6 → 7.4。实测 5★ 顶级画像均分 6.9~7.0，
     旧满额下评分分最高只有 0.60，S（0.82）对中场数学上不可达。
     7.4 = 本作标尺下「整季持续高光」的合理上限，S 可达但不廉价。 */
  const ratingScore=clamp(((s.avgRating||5.5)-6.0)/1.4,0,1);
  return impScore*0.4+ratingScore*0.6;
}
function isSGradeSeason(s){ return seasonGradeScore(s)>=0.82; }
function isAGradeSeason(s){ const x=seasonGradeScore(s); return x>=0.64 && x<0.82; }

/* ============================================================
   1205.8 N5：成熟期突破（中流砥柱专属，表现驱动，零 RNG）
   ------------------------------------------------------------
   24 岁开档的即战核心错过训练黄金窗，但实测瓶颈不是训练供给
   （生涯训练 XP 仅占 2.7%，关掉训练引擎峰值反而 +0.2），而是
   **潜力墙**：开档属性已贴近 cap，4 项落在 cap−3 衰减窗，
   同样的比赛 XP 买到的等级远少于 17 岁开档的天才。
   机制：窗口内每踢出一个 A 档及以上赛季，潜力上限 +30（cap +2），
   生涯最多 2 次。不是白送 —— 24 岁评级 0.41~0.52 全部够不到门槛，
   实测触发 0/6；坏赛季（0.35）也拿不到；27/28 岁即使踢出 0.96/1.00
   的 S+ 赛季同样拿不到（年龄窗是硬边界，实测 0/6）。
   判定读**已归档的 seasonSummary**（avgRating/impact 已舍入到 1 位），
   与成绩单 seasonGrade(s) 同一份数据 —— 玩家看到的档位就是触发档位。
   生产实测：峰值 218.0→229.7，与天才差距 18.2→6.5，触发 9/18。
   定标与归因见 data.js MATURITY_BREAK_* 注释 / tools/p2b-12058.js。
   纯确定性：不掷骰、不改属性、只抬 potential 上限，
   后续成长仍走 potMul / paAttrCap 既有通道（平台期训练仍只能挪点）。
   ============================================================ */
function maturityBreakEligible(g){
  const gg=g||G;
  if(!gg||gg.retired) return false;
  if(gg.origin!==MATURITY_BREAK_ORIGIN) return false;
  if(gg.age<MATURITY_BREAK_AGE_MIN||gg.age>MATURITY_BREAK_AGE_MAX) return false;
  return (gg.maturityBreaks||0)<MATURITY_BREAK_MAX;
}
/* 结算入口：advanceSeason 在 seasonSummary 归档后调用。
   返回 null = 未触发；否则返回 {pa,paBefore,gain,count,score}。 */
function settleMaturityBreak(g,summary){
  const gg=g||G;
  if(!maturityBreakEligible(gg)) return null;
  const score=seasonGradeScore(summary);
  if(!(score>=MATURITY_BREAK_GATE)) return null;
  const before=gg.potential;
  const after=Math.min(CA_CEIL,before+MATURITY_BREAK_STEP);
  if(after<=before) return null;                 /* 已顶到 CA_CEIL，不空转计次 */
  gg.potential=after;
  gg.maturityBreaks=(gg.maturityBreaks||0)+1;
  const info={paBefore:before,pa:after,gain:after-before,
    count:gg.maturityBreaks,score:Math.round(score*1000)/1000};
  /* 披露走 seasonSummary.maturityBreak（成绩单「成熟期突破」行）——
     不写 eventsLog：stable 档大事记区块按既有纪律整块隐藏
     （p0b-12054 F3 锁），写进去等于造一条读不到的死数据。
     成绩单行只在 mb 非空时渲染，天才/弃子与未达标赛季版面逐比特不变。 */
  return info;
}

/* ============================================================
   1204.2 主动示好 + 球队兴趣值系统
   ------------------------------------------------------------
   用户设计：签约改主动项 —— 玩家主动向球队示好，球队按自身处境
   与玩家发挥给「兴趣值」= 签下机会。1204.3 起被动报价市场已整体移除，
   示好是唯一的转会通道（母队续约除外）。

   兴趣 = 能力匹配(0~50) + 处境需求(0~25) + 表现声望(0~35) + 掷骰(±8)
   · 能力匹配：你在**对方联赛**的星级 vs 对方档位门槛（BAND_ROLE_REQ）。
     争冠队只肯给 4.2★+ 核心位，保级队 3★ 也敢要（BAND_ROLE_REQ 门槛）。
   · 处境需求：保级队饥不择食(22) > 中游(15) > 中上游(9) > 争冠队挑剔(4)。
   · 表现声望：上赛季评级分 ×18 + hot 加成 4 / cold 减 4 + 升级联赛 +5
     − 高龄折扣（31 岁起每岁 −0.8）。
     1204.6 校准（用户反馈「英超单季 70+40 兴趣只有 70，不可思议」）：
     旧版 rep 封顶 25，而 grade 在普通 S 赛季（35+10）就已顶满 1.0 ——
     恐怖赛季（74+42）与普通 S 赛季拿一样的 22 分，争冠队数学天花板
     50+4+22=76，掷骰后落到 70。grade 封顶后没有区分度是根因。
     新增「传奇产量加成」：贡献超过位置满额（GRADE_TARGET）的部分
     继续计价 —— 超额比每 +0.1 给 +1.2 分，封顶 +12。
     普通 S（超额比 ≈1.3）拿 +4，恐怖赛季（超额比 ≈2.6）拿满 +12。
     rep 上限 25 → 35：恐怖赛季对争冠队 50+4+34=88，掷骰后 80~96，
     核心定位稳拿；普通 S 赛季 80 上下，区分度回来了。
   · 掷骰 ±8：谈判的偶然性（同一支球队每次休赛期态度可能不同）。

   兴趣 ≥60 才递报价；60~69 轮换/有用一员、70~79 常规先发、80+ 核心。
   预览（interestPreview）纯确定性不耗 RNG；掷骰只在 approachClub 消耗一次。
   每休赛期 3 次机会（approachesLeft），同一休赛期不能重复示好同一家。 */
const INTEREST_THRESHOLD=60;
/* 1205.5 M1：生涯声望接入转会兴趣（单变量）。
   病因：G.rep 只在退役 legacy 分（×0.8）与 repLabel 被消费，
   interestBase 的 rep 分量是 grade 算的「表现分」，与生涯声望无关 ——
   管理层约谈奖惩（+6/−4）、前三声望（+3/+4）、升级（+5）对转会零影响，
   探针实测 rep 2→100 兴趣差值 = 0，约谈激励闭环断裂。
   修法：rep 分量追加 bonus = min(12, max(0, (rep−2)×0.15))。
   基准 2 = 开档声望（genius/youth 2、hometown 1 → bonus 0，首季地形不变）；
   K=0.15 与传奇加成同量级（+12 封顶），clamp(0,35) 不动。
   确定性，零 RNG。实测：首季天才对 t1~t3 仍全灭（rep≤4 → bonus≤0.3），
   英甲恐怖赛季跨级护栏不被绕过（51.5<60），三季后高 rep 画像兴趣上升。 */
const REP_INTEREST_K=0.15;        /* 每点声望的兴趣加分（基准以上） */
const REP_INTEREST_CAP=12;        /* 加分封顶（与传奇产量加成同量级） */
const REP_INTEREST_BASE=2;        /* 开档基准声望（以下不加分） */
function repInterestBonus(g){
  const gg=g||G;
  return Math.min(REP_INTEREST_CAP,Math.max(0,((gg.rep||REP_INTEREST_BASE)-REP_INTEREST_BASE)*REP_INTEREST_K));
}
const INTEREST_JITTER=8;
const APPROACHES_PER_OFFSEASON=3;
const INTEREST_NEED={title:4, upper:9, safe:15, releg:22};
/* 确定性兴趣值（不含掷骰）：预览/报价生成都走这里，零随机消耗 */
function interestBase(g,tier,clubIdx,summary){
  const gg=g||G;
  const st=caStars(calcCA(gg),tier);
  const band=bandOf(tier,clubIdx);
  const req=BAND_ROLE_REQ[band]||0;
  const fit=clamp(25+(st-3-req)*12.5,0,50);
  const need=INTEREST_NEED[band]||10;
  const grade=summary?seasonGradeScore(summary):0.4;
  const form=summary?marketForm(summary):'warm';
  let rep=grade*18+(form==='hot'?4:form==='cold'?-4:0);
  /* 1204.6 传奇产量加成：grade 在普通 S 赛季就顶满 1.0，之后没有
     区分度 —— 恐怖赛季（74+42）与刚够 S 的赛季（35+10）拿一样的分。
     改用「贡献超额比」继续计价：impact 折算回 38 场基准后除以位置
     满额（与 seasonGradeScore 同口径，中场角色满额随星级放宽），
     超过 1.0 的部分每 +0.1 给 +1.2 分，封顶 +12。
     普通 S（超额比 ≈1.3）+4；恐怖赛季（超额比 ≈2.6）拿满 +12。
     老存档 summary 缺 impact → 超额比 0，不加成，口径不变。 */
  if(summary&&summary.apps>0&&(summary.impact||0)>0){
    const apps=summary.apps||0;
    const imp=(apps>38)?summary.impact*38/apps:summary.impact;
    const midRole=['AM','box2box','DM'].indexOf(summary.role)>=0;
    const tG=clamp(((summary.stars||4)-3)/2,0,1);
    /* 1205.3 方案 A：传奇加成的超额比与评级同口径（分母乘 gradeMul）。
       低级别统治赛季的「超额」不再被英超量纲吞掉；英超成年恒 1 不变。 */
    const tgt=gradeTargetOf(summary).impact*gradeMulOf(summary)*(midRole?(1+0.5*tG*tG*tG):1);
    const overRatio=imp/tgt;
    if(overRatio>1) rep+=Math.min(12,(overRatio-1)*12);
  }
  if(tier<gg.clubTier) rep+=5;   /* 升级联赛：高级别球队更关注低级别球星 */
  if(gg.age>=31) rep-=(gg.age-30)*0.8;
  /* 1205.5 M1：生涯声望加分（约谈奖惩/前三/升级的长期回报在这里兑现）。
     放在传奇加成与年龄折扣之后、clamp 之前 —— 35 封顶不动，
     高 rep 不能把跨级衰减绕过去（fit 的跨级惩罚仍在）。 */
  rep=clamp(rep+repInterestBonus(gg),0,35);
  /* 1205.1 P3：被母队挂牌（管理层目标未达成）→ 下家知道「这人能买得到」，
     兴趣值 +12。这是**确定性预览加分**，零 RNG，与掷骰无关。
     注意方向：挂牌让「买你」更容易，不是让你更容易被拒绝 ——
     与 brutal 的 transferGateAdd（门槛加分，更难转会）是两条相反的通道。 */
  const listed=boardListed(gg)?BOARD_LIST_DISCOUNT:0;
  return {fit,need,rep,listed,total:fit+need+rep+listed,stars:st,band};
}
/* 兴趣值 → 定位承诺（按兴趣分档：80核心/70先发/其余轮换） */
function interestRole(interest){
  if(interest>=80) return 'key';
  if(interest>=70) return 'starter';
  return 'squad';
}

/* ============================================================
   1205.0 P2c · 冬季转会窗
   ------------------------------------------------------------
   旧世界一年只有一个窗口（休赛期），于是「赛季踢崩了想走」只能干等
   19 轮。真实足坛冬窗正是为这种处境存在的：半程看清了球队的天花板，
   要么走人，要么让俱乐部买人。

   规则（沿用夏窗那一套，不另起炉灶）：
     · 开窗时机：联赛第 19 轮踢完（半程），到第 23 轮结束关窗 —— 4 周；
     · 每冬窗**只够办一件事**：示好 1 次（夏窗 3 次），
       或向母队提 1 个要求（夏窗 2 个）；
     · 窗口互斥照旧：向母队开了口就不能再接触下家，
       接受了转会就不能再向新东家提条件；
     · 冬窗只办「转会窗该办的事」：补强 / 续约加薪。
       战术倾斜与设施改善是季前工程，不在冬窗受理。

   **窗口口径**：夏窗与冬窗同属一个 G.season，所以旧的
   demandMadeThisWindow / transferredThisWindow（只按 season 过滤）
   会把夏窗的记录误判成冬窗已操作。这里给记录加 win 标记，
   所有窗口判定都按 (season, win) 双键过滤。
   老档记录没有 win → 一律视为 'summer'，行为不变。

   随机纪律：开窗/关窗/预览全部零 RNG。只有玩家真的点「示好」
   或「提要求」才掷骰 —— 所以 stable 档开着冬窗也不会漂移基线。 */
const WINTER_OPEN_ROUND  = 19;   /* 第 19 轮踢完开窗（半程） */
const WINTER_CLOSE_ROUND = 23;   /* 第 23 轮踢完关窗（4 周窗口） */
const APPROACHES_PER_WINTER = 1;
const VOICE_BUDGET_WINTER   = 1;
const WINTER_DEMAND_KINDS   = ['reinforce','payrise'];

/* 当前市场窗口：联赛还没开踢 = 夏窗，赛季进行中 = 冬窗。
   注意这是「记录归属」口径，不是「窗口开着」口径 ——
   第 1~18 轮也返回 winter，但那段时间根本没有任何市场入口。

   口径 = 全局 viewRound（UI 与引擎共享的运行时指针，engine.js 顶部声明）。
   它由 startSeason / syncSeason / restoreSeason 归零、每周自增，
   是「这个赛季踢到第几轮」的唯一真相。G.viewRound 只是它的存档快照
   （saveGame 写入、读档时恢复），不能反过来当判定依据 ——
   赛季跑完后快照停在 38，而指针已被 startSeason 归零，读快照会把
   休赛期误判成赛季中段。纯引擎沙箱同样声明这个全局，口径一致。 */
function marketRound(g){
  const gg=g||G;
  if(typeof viewRound==='number') return viewRound;
  return (gg&&typeof gg.viewRound==='number')?gg.viewRound:0;
}
function marketWindow(g){
  const gg=g||G;
  if(!gg) return 'summer';
  const played=(gg.league&&typeof gg.league.round==='number')?gg.league.round:0;
  return (played>0||marketRound(gg)>0)?'winter':'summer';
}
/* 记录归属的窗口（老档无 win → summer） */
function recWindow(r){ return (r&&r.win)||'summer'; }
/* 冬窗现在开着吗（确定性预览，零 RNG）。
   已办过事（示好用完 / 提过要求 / 已转会）→ 窗口对玩家关闭。 */
function winterWindowOpen(g){
  const gg=g||G;
  if(!gg||gg.retired||!gg.league) return false;
  const vr=marketRound(gg);
  if(vr<WINTER_OPEN_ROUND||vr>=WINTER_CLOSE_ROUND) return false;
  if(gg.winterUsed) return false;
  if(transferredThisWindow(gg)) return false;
  return true;
}
/* 冬窗状态摘要（UI 封面用，零 RNG） */
function winterInfo(g){
  const gg=g||G;
  const vr=marketRound(gg);
  const open=winterWindowOpen(gg);
  const log=((gg&&gg.approachLog)||[]).filter(a=>recWindow(a)==='winter');
  const dm=((gg&&gg.demandLog)||[]).filter(r=>r.season===(gg&&gg.season)&&recWindow(r)==='winter');
  const used=!!(gg&&gg.winterUsed)||log.length>0||dm.length>0;
  let phase='before';
  if(vr>=WINTER_CLOSE_ROUND) phase='closed';
  else if(vr>=WINTER_OPEN_ROUND) phase=used?'used':'open';
  return {open,phase,used,roundsLeft:Math.max(0,WINTER_CLOSE_ROUND-vr),
    approachesLeft:Math.max(0,APPROACHES_PER_WINTER-log.length),
    log,demands:dm};
}
/* 关窗（办完事 / 轮次走完）。零 RNG。 */
function closeWinterWindow(g){
  const gg=g||G;
  if(gg) gg.winterUsed=true;
}
/* 本窗口的示好机会上限 */
function approachesLimit(g){
  return marketWindow(g)==='winter'?APPROACHES_PER_WINTER:APPROACHES_PER_OFFSEASON;
}
/* 本窗口已示好次数（按窗口过滤，不读 approachesLeft —— 那是跨窗口共用字段） */
function approachesUsed(g){
  const gg=g||G;
  const win=marketWindow(gg);
  return ((gg&&gg.approachLog)||[]).filter(a=>recWindow(a)===win).length;
}
/* 本窗口剩余示好机会（确定性，UI 与引擎共用） */
function approachesLeftOf(g){
  return Math.max(0,approachesLimit(g)-approachesUsed(g));
}
/* 本窗口已尝试过的要求种类（从 demandLog 现算，冬夏互不干扰） */
function demandTriedOf(g){
  const gg=g||G;
  const win=marketWindow(gg);
  const season=gg?gg.season:0;
  return ((gg&&gg.demandLog)||[])
    .filter(r=>r.season===season&&recWindow(r)===win).map(r=>r.kind);
}
/* 示好：消耗一次机会 + 一次掷骰。返回结果对象（UI 直接渲染）。
   兴趣 ≥ 阈值 → 生成报价插到 offers 最前（kind:'approach'）；
   否则只记录「对方婉拒」，不产生报价。 */
function approachClub(g,tier,clubIdx){
  const gg=g||G;
  const win=marketWindow(gg);
  /* 1205.0 P2c：冬窗必须在窗口期内才受理（拦截在掷骰之前）。
     夏窗不受此限 —— 休赛期 league.round 已随重建归零，走 summer 分支。 */
  if(win==='winter'&&!winterWindowOpen(gg)) return {ok:false,reason:'windowClosed'};
  /* 1204.8c：本窗口已向母队提过条件（无论成败）→ 选择了留队谈判，
     转会路线封死。拦截在掷骰之前：不消耗机会、不消耗 RNG。 */
  if(demandMadeThisWindow(gg)) return {ok:false,reason:'demandMade'};
  if(approachesLeftOf(gg)<=0) return {ok:false,reason:'noChance'};
  const key=tier+':'+clubIdx;
  if(tier===gg.clubTier && clubIdx===gg.clubIdx) return {ok:false,reason:'ownClub'};
  /* 同一窗口不能重复示好同一家（跨窗口可以再来 —— 冬窗被拒夏窗再试是合理的） */
  if((gg.approachLog||[]).some(a=>a.key===key&&recWindow(a)===win)) return {ok:false,reason:'dup'};
  const summary=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  const base=interestBase(gg,tier,clubIdx,summary);
  const jitter=Math.round((rnd()*2-1)*INTEREST_JITTER);
  /* 1205.1 P3：brutal 的转会门槛加分（transferGateAdd:18）——
     残酷档里下家更挑剔，同样的表现换不到同样的兴趣。
     实现为**兴趣值扣减**（等价于门槛抬高），stable/drama 恒 0。
     确定性计算，不额外消耗 RNG。 */
  const gateAdd=narrativeCfg(gg).transferGateAdd||0;
  const interest=clamp(Math.round(base.total+jitter-gateAdd),0,100);
  gg.approachesLeft=Math.max(0,(gg.approachesLeft||0)-1);
  const rec={key,tier,clubIdx,club:clubName(tier,clubIdx),interest,
    fit:base.fit,need:base.need,rep:base.rep,jitter,season:gg.season,win};
  if(!Array.isArray(gg.approachLog)) gg.approachLog=[];
  gg.approachLog.push(rec);
  if(interest>=INTEREST_THRESHOLD){
    const role=interestRole(interest);
    /* 待遇随兴趣溢价：80+ 核心周薪 ×1.2，70+ ×1.05，其余基准 */
    const payMul=interest>=80?1.2:interest>=70?1.05:1;
    /* 1205.3 方案 B（T1 报价两把尺子）：报价薪资改锚**目标俱乐部市场价**。
       ------------------------------------------------------------
       旧公式 mv×0.012×(0.9+rnd×0.6)×payMul+8 锚的是球员身价，而合同
       上限锚的是目标俱乐部财力（clubTopPay）——两把尺子没对齐：
         · 英甲 4.5★（mv422）→ 全国联赛争冠队报价 25，签约后首场
           updateValue 按 t5 帽 10 静默砍薪 60%（违约式砍薪，实测）；
         · 英超 5★（mv4730）→ 英冠报价 79，只有该级市场参考 150 的 53%
           （给不起）；→ 全国联赛报价 25 vs 市场参考 4.8（5 倍超额）。
       marketSalary({clubTier:目标,clubIdx:目标}) 本来就是「按目标财力
       钳制的市场价」（续约报价已用它），这里对齐同一口径：
         报价 = 目标市场价 × 兴趣溢价 × 谈判浮动(0.9~1.1)，
         整体（含现合同+3 保底）钳到目标帽 —— 保底不再能穿出帽子，
         「签多少拿多少」恒成立。rnd 消耗保持 3 次（jitter+浮动+年限），
         stable 逐比特基线不受影响（stable 从不示好，此路径零触达）。 */
    const targetCap=Math.min(SALARY_CEIL,clubTopPay(gg,tier,clubIdx));
    const targetMS=marketSalary({marketValue:gg.marketValue,clubTier:tier,clubIdx:clubIdx});
    const offer={
      kind:'approach',
      club:clubName(tier,clubIdx), tier, clubIdx,
      band:bandOf(tier,clubIdx),
      role:ROLE_PLAN[role].name,
      salary:Math.round(clamp(
        Math.max(gg.salary+3,targetMS*payMul*(0.9+rnd()*0.2)),
        0.8,targetCap)*10)/10,
      years:ri(2,4), interest, win
    };
    gg.offers.unshift(offer);
    rec.offer=true;
    /* 冬窗只够办一件事：示好一次即关窗 */
    if(win==='winter') closeWinterWindow(gg);
    return {ok:true,interest,offer,rec};
  }
  rec.offer=false;
  if(win==='winter') closeWinterWindow(gg);
  return {ok:true,interest,offer:null,rec};
}

/* ============================================================
   1204.4 话语权系统（薪资 = 更衣室地位，不是可支配的钱）
   ------------------------------------------------------------
   用户原话：「薪资其实不应该被看成钱，因为没法真实享受到，额外的恢复
   这些会出戏。薪资高代表了更衣室的地位高，意味着有更强的话语权。」

   于是周薪不再换任何消费品，它换的是**说话的分量**：
     话语权 = 薪资地位(0~50) + 留队年资(0~30) + 上季表现(0~20)
   · 薪资地位：你的周薪 ÷ 这家俱乐部的顶薪水平。小球队给得起的顶薪低，
     你在英乙拿 5 千欧就是队内顶薪（50 分满）；在英超争冠队拿 250 千欧
     也只是中上（≈31 分）。→ 「宁为鸡头」的取舍真实成立。
   · 留队年资：连续留队每季 +6，封顶 30（5 季）。**转会清零**。
   · 上季表现：S=20 / A=14 / B=8 / C=3 / 其余 0。

   一石二鸟（用户指出的两个好处）：
     ① 小球队留不住人 —— 给不起高薪，球员的话语权天花板就低；
     ② 鼓励留队 —— 年资是白给的 30 分，转会一次全部归零。
   与主动示好（1204.2）正好构成闭环：走，还是留，两边都有真实代价。

   休赛期只能提**一个**要求，三档门槛：
     补强 ≥40 / 战术倾斜 ≥55 / 设施改善 ≥70
   球队有概率拒绝（成功率随话语权上升，45%~92%，不是必成）。
   拒绝不消耗那一次机会，但掉 2 点声望，且**同一要求本休赛期不能再提**
   （防止反复掷骰刷成功 —— 每种要求每休赛期只尝试一次）。

   三个要求都是「俱乐部的行为」，不是球员超能力：
     · 补强    → 俱乐部买人：母队班底 +4~8 点（累计上限 24，每季自然流失 3）
                 1204.6 校准：单次引援对标「下级冠军 → 本级保级」水平，
                 一次窗口能把班底从保级档抬进中下游（+4%~8% 进攻）。
     · 战术倾斜 → 教练把球权交给你：个人份额上限 +5%，但**球队整体 xG ×0.96**
                  （球队围着你转，整体效率是要付代价的；队友有微词）
     · 设施改善 → 训练基地升级：恢复率提升（累计 3 级，长期资产；
                  满级后不再受理，不消耗机会 —— 1204.6）

   随机纪律：voiceScore / 门槛 / 成功率预览**全部确定性、零 RNG**；
   只有 makeDemand 真正提交时消耗一次 rnd()（与 approachClub 同一原则）。 */
const VOICE_TENURE_PER_SEASON=6;      /* 连续留队每季 +6 */
const VOICE_TENURE_MAX=30;            /* 年资分封顶（5 季） */
const VOICE_PAY_MAX=50;               /* 薪资地位分封顶 */
/* 1204.8c 表现分加权（用户：「上赛季表现占比太低，初始薪资低，
   即使有爆炸发挥也很难在几个赛季里通过发挥成功加薪，只能转会涨薪」）。
   ------------------------------------------------------------
   旧表 S=20 / A=14 / B=8 / C=3，满分只占 20%。探针实测（10 季）：
   天才出身前 4 季话语权 12/21/28/36，**一次都摸不到加薪门槛 40**；
   而同期薪资地位分只有 8~12（低级别合同 1.2~2 千欧），
   年资要 5 季才攒满 30 —— 于是「踢得好 → 想加薪 → 分量不够 → 只能转会」。
   表现是唯一能**立刻**兑现的分量，权重必须压过起薪带来的先天差距。
   新表 S=35 / A=25 / B=14 / C=5：
     · 一个 S 赛季（35）+ 一季年资（6）= 41 → 当季就能提加薪；
     · A 赛季（25）+ 两季年资（12）= 37，第三季 43 → 稳定发挥两三年也能谈；
     · B/C 仍谈不动（表现不够就该攒），不是白送。
   满分结构变为 薪资 50 + 年资 30 + 表现 35 = 115，total 仍 clamp 到 100 ——
   顶级球员满分更容易达成，但预算制（门槛之和 ≤ 话语权、最多 2 个）
   保证一季最多办两件事，总量没有变多。 */
const VOICE_FORM={S:35,A:25,B:14,C:5}; /* 上季表现分 */
const VOICE_REQ_MIN={reinforce:40, payrise:40, tactics:55, facility:55};
/* 1204.8：改为预算制（见 canDemand）。旧的「每休赛期 1 个」硬限制废除，
   保留常量仅为存档兼容读取；实际约束是「门槛之和 ≤ 话语权」+ 最多 2 个。 */
const VOICE_DEMANDS_PER_OFFSEASON=2;  /* 兼容字段：剩余可提个数的上限 */
const VOICE_REFUSE_REP=2;             /* 被拒绝掉的声望 */
/* 1204.7 续约加薪（第四个要求，门槛 40 —— 与补强同档，是「入门级」诉求）。
   ------------------------------------------------------------
   为什么加这一项：旧三格里，补强是唯一值得反复提的（长期资产），
   设施满 3 级即废、倾斜一季即失效 —— 玩家最优解退化成「永远提补强」。
   加薪是最贴近真实球员生涯的诉求（续约谈判的核心就是钱），而且它
   **自我强化又自我封顶**：涨薪 → 薪资地位分上升 → 话语权更高 →
   更容易提别的要求；但 salary 受 clubTopPay 与 SALARY_CEIL 双重封顶，
   拿满顶薪后这张卡永久拒收，逼玩家去更大的俱乐部。
   ------------------------------------------------------------
   1204.8 薪资合同化后**不再需要 salaryBonus 倍率**：salary 本身就是
   合同数字，updateValue 不再重算它，谈成后直接写 G.salary 即可。
   起步低薪（START_PAY）+ 升级只小涨（PROMOTE_PAY_MUL）共同保证
   「合同数字长期低于市场参考价」，加薪要求才有真实空间。 */
const PAYRISE_MIN=0.15;               /* 单次加薪下限 +15% */
const PAYRISE_MAX=0.25;               /* 单次加薪上限 +25% */
/* 1204.8 起步合同周薪（千欧/周）：按出身起点级别定，**远低于该级顶薪**。
   ------------------------------------------------------------
   用户反馈：「年轻球员即使能力高也薪资较低（真实世界），涨薪往往来自
   加薪和转会」。旧实现 newGame 硬编码 salary:25，两个后果：
     · 全国联赛（顶薪 4~10）起步就 25 —— 超出俱乐部财力上限 6 倍；
     · 英甲（顶薪 32）起步 25 = 78% 帽子，第一季就没加薪空间。
   真实世界：17 岁青训天才在低级别拿的是青年队合同，哪怕表现炸裂，
   薪水也要等下一次谈判才涨。这里按级别给「该级顶薪的 20%~30%」。 */
const START_PAY={5:1.2, 4:3.5, 3:8, 2:22, 1:60};
/* 1204.8 随队升级的合同跟涨幅度：工资帽 ×3.4，但球员合同只 ×1.12。
   ------------------------------------------------------------
   用户要的现实落差：俱乐部升级后转播分成暴涨、工资帽翻几倍，但球员
   合同是签字时定死的，不会自动跟着翻 —— 这正是「要求加薪，否则就转会」
   的现实动机来源。旧实现升级后 updateValue 按新级别身价重算，球员
   薪资 ×2.4 直接追平帽子，落差消失、加薪要求作废。
   降级时不反向扣（合同受保护），只在超出新帽子时由 updateValue 兜底下调。 */
const PROMOTE_PAY_MUL=1.12;
/* 1204.8 合同自然保底：每季留队时，合同至少跟到「市场参考价 × 保底比例」。
   ------------------------------------------------------------
   为什么必须有保底：薪资合同化 + 低起薪之后出现**死锁**（探针实测）——
   低薪 → 薪资地位分低 → 话语权低 → 提不了加薪要求 → 永远低薪。
   英冠 22 起薪的画像连续 5 季合同一动不动，话语权卡在 56 摸不到 55+40。
   真实世界里合同也有年度小幅递增条款与保底线，不会 5 年不涨。
   取市场价的 35%：既保证「合同长期低于市场价」（加薪有空间），
   又让薪资分随能力自然爬升，不至于把话语权锁死在低档。 */
const PAY_FLOOR_RATIO=0.35;
/* 1204.8 保底的**每季涨幅上限**：保底只能把合同托到「上季合同 ×1.25」。
   ------------------------------------------------------------
   为什么必须再加这道闸：低级别的市场参考价直接被帽子钳住（全国联赛
   身价再高，marketSalary 也只有 4），于是「市场价 ×35%」= 帽子 ×35%。
   若保底不设步长，升级当季合同会从 1.2 一步跳到 3.5（×2.9），反而
   **比工资帽涨得还多**（帽 ×2.5）—— 用户要的「帽大涨、球员小涨」
   当场反转，×1.12 的升级跟涨被完全压过（探针实测）。
   加上步长后：升级当季合同只 ×1.12~1.25，之后几季才慢慢爬向 35%。
   扫描 1.15/1.20/1.25/1.35 定标取 1.25 —— 既保住升级落差，
   又让话语权 8 季内爬到 70+（1.15 时合同长期只占帽 14%~24%，太憋）。 */
const PAY_FLOOR_STEP=1.25;
/* 1204.8c 表现驱动的合同保底（用户：「爆炸发挥也很难在几个赛季里
   通过发挥成功加薪，导致薪资地位一直不涨，成为死循环」）。
   ------------------------------------------------------------
   旧保底是**一个固定比例 35% + 固定步长 1.25**，与踢得好不好完全无关。
   探针实测（天才出身 10 季）：合同 1.2 → 1.6 → 2 → 2.8 → 3.5 → 4.9 →
   6.1 → 7.6 → 10.6，而同期俱乐部帽子从 5 涨到 220 ——
   薪资地位分一路从 12 掉到 2.4。每升一级，帽子 ×2.5~3.4，
   合同只 ×1.25，**差距越拉越大**，「表现好」在合同上完全看不见。
   现实里爆发赛季就是续约谈判的筹码：金靴赛季俱乐部会主动加价留人。
   所以保底比例与步长都按**上季评级**分档：
     S → 托向市场价 70%，单季最多 ×1.75
     A → 60%，×1.55   B → 45%，×1.35   C/其余 → 35%，×1.25（旧口径）
   保级/平庸赛季仍走旧曲线（升级落差保留），
   爆发赛季一季就能把合同追到市场价的七成 —— 薪资地位分随之跳升，
   话语权不再被起薪锁死。仍然只上托不下调，且受俱乐部财力钳制。 */
const PAY_FLOOR_BY_GRADE={S:{ratio:0.70,step:1.75},A:{ratio:0.60,step:1.55},
  B:{ratio:0.45,step:1.35},C:{ratio:0.35,step:1.25}};
function payFloorOfGrade(summary){
  const x=summary?seasonGradeScore(summary):0;
  const grade=x>=0.82?'S':x>=0.64?'A':x>=0.45?'B':x>=0.26?'C':'D';
  return PAY_FLOOR_BY_GRADE[grade]||{ratio:PAY_FLOOR_RATIO,step:PAY_FLOOR_STEP};
}
/* 俱乐部顶薪水平（千欧/周）：按级别 × 档位。
   ------------------------------------------------------------
   这同时是**薪资天花板**（1204.4）—— 一家俱乐部给不起超出财力的薪水。
   为什么必须让周薪上限跟着俱乐部走：
     旧版周薪硬上限 250 千欧，而英甲顶薪才 32~60。天才球员在英甲
     就已经拿满 250 → 薪资地位分恒为满分 50，用户明确要的
     「小球队给不起高薪、所以留不住人」根本不存在，低级别反而白送话语权。
   现在 salary ≤ clubTopPay：
     · 全国联赛保级队顶薪 4 千欧/周 → 你在那里就是拿 4（地位分虽满，
       但绝对收入极低，且这家俱乐部买不起人）；
     · 英超争冠队顶薪 400 → 5★ 拿 250 只是队内中上（地位分 ≈31）。
   于是「留在小球队当鸡头」与「去豪门当凤尾」是两种真实不同的生涯。 */
const CLUB_TOP_PAY={
  1:{title:400, upper:300, safe:220, releg:170},
  2:{title:150, upper:110, safe:80,  releg:60},
  3:{title:60,  upper:45,  safe:32,  releg:24},
  4:{title:25,  upper:18,  safe:13,  releg:10},
  5:{title:10,  upper:7,   safe:5,   releg:4}
};
/* 1204.8c 全局硬上限（千欧/周）：250 → 400。
   ------------------------------------------------------------
   用户实测：「薪资到英超顶薪也只有 42/50」。根因是**两把尺子不一致**：
   英超上游档俱乐部顶薪 300、争冠档 400，而全局硬顶卡在 250 ——
   球员永远拿不到俱乐部真正给得起的数，薪资地位分（salary/clubTopPay×50）
   于是被永久钳在 41.7 / 31.3，「拿满队内顶薪」在顶级俱乐部数学上不可达。
   现实里英超顶薪球员周薪确实在 300~400 千欧量级，250 是旧版留下的过时帽子。
   现在硬顶与最高档俱乐部财力对齐（400），地位分的分母与分子同尺，
   争冠队核心真的能拿满 50/50；小球队仍受自己的 clubTopPay 钳制，
   「小球队给不起高薪、所以留不住人」这条设计完全不动。 */
const SALARY_CEIL=400;                /* 全局硬上限（千欧/周），与英超争冠档财力对齐 */
const REINFORCE_CAP=24;               /* 补强累计上限（班底点数；1204.6：10→24，约 3~4 个窗口满额） */
const REINFORCE_DECAY=3;              /* 每季自然流失（人会老、会被卖；1204.6：2→3，维持满额需持续投入） */
const REINFORCE_GAIN_MIN=4;           /* 单次引援下限（1204.6：2→4，一次窗口至少买到主力级补强） */
const REINFORCE_GAIN_MAX=8;           /* 单次引援上限（1204.6：4→8，对标「下级冠军→本级保级」水平） */
/* 1205.2 · 补强边际递减（第 5 问：无脑要求补强存在路径依赖）
   ------------------------------------------------------------
   用户实测：「无脑要求增强球队阵容存在路径依赖」。
   四项要求里补强是唯一**收益恒定、永不衰减**的永久资产：
     · 设施满 3 级即废、倾斜一季即失效、加薪受顶薪封顶 —— 都有天然终点；
     · 补强每次稳定 +4~8，堆到 24 之前每一次都同样香，流失只有 3/季。
   于是「每季能提就提补强」不需要任何思考，其余三项形同摆设。

   **测量口径的坑（务必记住，前一版探针据此得出过错误结论）**：
   ① 提要求必须放在 advanceSeason **之后**。夏窗补强走
      refreshClubStrength → L.round===0 → createLeague 整表重建 →
      积分榜清零；放在结算之前会让 leaguePos 读到 20 支 0 分队的
      乱序名次，升降级判定全废（曾测出「从不提要求反而生涯最高」）。
   ② 不能直接比「末季积分」：三策略末季往往不在同一级别，
      卡在英甲刷 87 分不代表比升到英冠拿 77 分更强。
      必须按级别归一化（同级别季样本对照 + 折算分）。

   修法：**边际递减**。已经买得越多，市场上剩下的好球员越少，
   下一次能买到的增量越小（真实转会窗就是这样：先买得到的人最值）。
     before 0~3   → 满额 4~8（首次引援完全不变，新手体验不动）
     before 4~9   → ×0.7  → 3~6
     before 10~15 → ×0.45 → 2~4
     before 16+   → ×0.25 → 1~2
   配合每季 −3 的自然流失，堆到 10 点以后净收益趋近于零（买 2~4、掉 3），
   而加薪/设施/倾斜的价值不随堆叠衰减 —— 混合策略这才成为真实选择。

   20 seed × 10 季真实路径实测（英甲起步，131 个同级别季样本）：
     无脑补强 59.1 分 / 折算分 219.9 / 末季补强 7.2
     补强加薪交替 58.5 分 / 折算分 221.9（差 0.6 分）
     设施优先 58.9 分 / 折算分 224.6（**已反超无脑补强**）
   改动前同口径：无脑补强折算分 225.0、末季补强 12.8。
   —— 「一直选补强就赢」的路径依赖消失，三条路各有胜负。

   **随机流铁律**：递减只改 ri() 的**上下界**，不改调用次数（恒 1 次 rnd）。
   且 before<4 时上下界与旧版完全相同（4~8），所以 stable 叙事档
   （从不提要求、clubBoost 恒 0）以及一切「首次补强」路径逐比特不变。
   老档无需迁移：递减是现算的，不存字段。 */
const REINFORCE_DIM_STEPS=[
  {at:0,  mul:1},      /* 班底还薄：市场上全是能立刻提升主力的人 */
  {at:4,  mul:0.7},    /* 已买到主力级：开始要挑，性价比下降 */
  {at:10, mul:0.45},   /* 半套引援到位：只剩轮换级补强 */
  {at:16, mul:0.25}    /* 接近满额：边缘补强，净收益抵不过每季流失 */
];
function reinforceGainRange(before){
  const b=Math.max(0,Math.min(REINFORCE_CAP,before||0));
  let mul=1;
  for(const s of REINFORCE_DIM_STEPS){ if(b>=s.at) mul=s.mul; }
  /* 下限至少 1：永远买得到人（不会出现「谈成了却 0 收益」的挫败） */
  return {lo:Math.max(1,Math.round(REINFORCE_GAIN_MIN*mul)),
          hi:Math.max(1,Math.round(REINFORCE_GAIN_MAX*mul)),mul};
}
/* 1205.2 · 递减的**可见性**（第 5 问配套）。
   数值改了但 UI 还写「+4~8 点」，玩家只会觉得「这次买亏了」，
   而不是理解「班底已经厚了，边际收益本来就该下降」。
   所以要求卡与结果弹层都按当前班底现算这一档，并给一句人话解释。
   纯确定性、零 RNG，预览路径安全。 */
function reinforceDimNote(before){
  const b=Math.max(0,Math.min(REINFORCE_CAP,before||0));
  const rg=reinforceGainRange(b);
  if(rg.mul>=1) return {range:`+${rg.lo}~${rg.hi} 点`,why:''};
  const why=b>=16?'班底已经很厚，市场上只剩边缘补强 —— 买 1~2 点，每季还要流失 3 点。'
    :b>=10?'半套引援已经到位，剩下能买到的只有轮换级球员。'
    :'主力级的人已经买过一轮，再买就得挑，性价比开始下降。';
  return {range:`+${rg.lo}~${rg.hi} 点`,why};
}
const FACILITY_CAP=3;                 /* 设施等级上限 */
const FACILITY_REST_PER_LV=1.5;       /* 每级：休息日恢复 +1.5%（容量） */
const FACILITY_TRAIN_PER_LV=1.0;      /* 每级：训练日基础恢复 +1.0% */
/* 1204.7 医疗中心：设施满 3 级后，这张卡不再永久废掉，而是转为「医疗中心」。
   ------------------------------------------------------------
   为什么改：探针实测设施的真实作用点只有「练满 5 天」与「双赛周」——
   普通周练 3 天时 0 级与 3 级都是 100% 体能（完全溢出）。加上门槛 70
   是四项里最高的（英超中游 2 季 B = 68.7 分，差 1.3 分摸不到），
   而升满 3 级后这张卡永久闲置 —— 高门槛买一个很快就废的格子，最不划算。
   两处修法：
     · 门槛 70 → 55（与战术倾斜同档，中游老将够得着）；
     · 满级后再提 → 建医疗中心（medicalTier 0→1），31+ 衰退期属性流失
       概率 ×0.85（减缓 15%）。这是真实俱乐部的做法：训练基地到顶之后，
       钱花在运动医学与恢复科学上，让老将的职业生涯多撑两年。
   强度定标（16 seed，31→37 岁七季各 38 周训练，末尾 CA）：
     ×0.75 → 132.1→159.9（+27.8，约 1 星）：37 岁还能保住 4★，年龄曲线被抹平；
     ×0.80 → 153.5（+21.4）：仍偏强；
     ×0.85 → 148.7（+16.6，约 0.55 星）：老将明显更耐用，但 37 岁仍在 3★ 档。
   取 0.85 —— 「多撑两年」是延寿，不是返老还童。
   医疗中心是**长期资产**，与设施一样转会留在旧东家。 */
const MEDICAL_DECAY_MUL=0.85;         /* 医疗中心：衰退期属性流失概率 ×0.85 */
const TILT_SHARE_BONUS=0.05;          /* 战术倾斜：个人份额上限 +5% */
/* 1204.7 倾斜重做：raw 乘数按角色差异化 + persScale 上限放开。
   1204.4~1204.6 实测：统一 1.06 + 球队 xG×0.96 时，5★ 前锋开倾斜反而
   −1 球、边锋 −2 球、全19 −4 球 —— 代价吃掉全部收益，「取舍」变成「纯亏」。
   根因不在参数大小，而在**通道**：raw 乘数同时进 persGoalExpect 的分子
   和调用方的 persRaw 分母，比值恒等 → persScale 完全抵消；若只乘分子，
   缩放 >1 又被 clamp(...,1) 钳掉。两条路都只剩球队 xG 的纯代价。
   修法：分母去掉倾斜乘数，persScale 上限放到 tiltGoalMul（见 simMatch），
   倾斜这才真正落到进球结算上。角色差异化：终结型（poacher/target/insidef）
   ×1.12，组织型 ×1.10（1.06 时边锋/前腰仍持平偏亏）。代价 ×0.98。
   24 seed 同 seed 配对实测（个人进球 Δ / 球队 GF Δ）：
     5★前锋 +2.7 / −1.7   5★边锋 +1.5 / −4.5   5★前腰 +0.6 / −0.5
     4.5★前锋 +2.3 / +0.7  全19前锋 +4.1 / −0.3
   个人净收益全部转正、球队盘子仍有取舍 ——「教练把球权交给你」真的给到球权。 */
const TILT_RAW_FINISH=1.12;           /* 终结型角色：球权与终结机会 +12% */
const TILT_RAW_BUILD=1.10;            /* 组织型角色：+10%（1204.7 实测 1.06 时边锋/前腰持平偏亏） */
const TILT_FINISH_ROLES={poacher:1,target:1,insidef:1};
function tiltRawMul(g){
  const gg=g||G;
  return TILT_FINISH_ROLES[gg.fieldRoleId]?TILT_RAW_FINISH:TILT_RAW_BUILD;
}
const TILT_TEAM_XG=0.98;              /* 代价：球队整体期望 ×0.98（1204.7：0.96→0.98） */

/* 这家俱乐部的顶薪水平（确定性） */
function clubTopPay(g,tier,clubIdx){
  const gg=g||G;
  const t=(tier!=null?tier:gg.clubTier);
  const idx=(clubIdx!=null?clubIdx:gg.clubIdx);
  const row=CLUB_TOP_PAY[t]||CLUB_TOP_PAY[3];
  return row[bandOf(t,idx)]||row.safe;
}
/* 上季表现分：读 history 最后一条的评级（与成绩单同口径） */
function voiceFormScore(summary){
  if(!summary) return 0;
  const x=seasonGradeScore(summary);
  const grade=x>=0.82?'S':x>=0.64?'A':x>=0.45?'B':x>=0.26?'C':'D';
  return VOICE_FORM[grade]||0;
}
/* 话语权分解（纯确定性，预览与结算共用；零 RNG） */
function voiceScore(g){
  const gg=g||G;
  const top=clubTopPay(gg);
  const pay=clamp((gg.salary||0)/Math.max(1,top)*VOICE_PAY_MAX,0,VOICE_PAY_MAX);
  const tenure=clamp((gg.tenureSeasons||0)*VOICE_TENURE_PER_SEASON,0,VOICE_TENURE_MAX);
  const summary=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  const form=voiceFormScore(summary);
  /* 1205.1 P3：队长袖标 +10 话语权 —— 更衣室里你说话有分量，
     这是「长期留队 + 核心定位 + 稳定表现」熬出来的地位，不是钱买来的。
     无袖标（含 stable 档）恒 0，既有话语权口径逐比特不变。 */
  const captain=isCaptain(gg)?CAPTAIN_VOICE_BONUS:0;
  return {pay,tenure,form,captain,top,total:clamp(pay+tenure+form+captain,0,100),
    tenureSeasons:gg.tenureSeasons||0};
}
/* 提交要求时的成功率（确定性预览）：门槛处 45%，每高 1 分 +1.2%，封顶 92% */
function demandChance(voice,kind){
  const min=VOICE_REQ_MIN[kind];
  if(min==null) return 0;
  if(voice<min) return 0;
  return clamp(0.45+(voice-min)*0.012,0.45,0.92);
}
/* ============================================================
   1204.8 话语权预算制（用户反馈：「超过 55 就没有意义了」）
   ------------------------------------------------------------
   旧实现每休赛期只能提 1 个要求（VOICE_DEMANDS_PER_OFFSEASON=1）。
   四档门槛是 40/40/55/55，于是话语权 55 和话语权 100 能做的事**完全一样**
   —— 顶薪老臣攒到满分却和刚够门槛的新人一个待遇，55 以上纯属浪费。
   改为**预算制**：本休赛期可提要求的「门槛之和」不得超过话语权总分。
     · voice 40~79  → 只能提 1 个（40 或 55）
     · voice 80~94  → 40+40 = 80，可提两个入门档（补强 + 加薪）
     · voice 95~100 → 40+55 = 95，可提一个入门 + 一个进阶
     · 55+55 = 110  → 任何话语权都超额，永远只能二选一
   这样「话语权更高」第一次有了真实兑现，而**总量没有变多**：
   最多 2 个、且必须是低门槛组合，不会出现一季把四件事全办完。
   ------------------------------------------------------------
   随机纪律：额度只在**谈成时**扣除（被拒不扣，与旧版「拒绝不消耗机会」
   一致）；canDemand 是纯确定性预览，零 RNG。 */
const VOICE_BUDGET_MAX_REQ=2;         /* 每休赛期最多谈成 2 个要求（硬上限） */
/* 本窗口最多谈成的要求个数（1205.0：冬窗只够办一件事） */
function demandCapOf(g){
  return marketWindow(g)==='winter'?VOICE_BUDGET_WINTER:VOICE_BUDGET_MAX_REQ;
}
/* 本窗口已占用的预算额度（只统计**谈成**的，被拒不占额）。
   1205.0：按 (season, win) 双键过滤 —— 夏窗谈成的不占冬窗额度。 */
function demandSpent(g){
  const gg=g||G;
  const log=(gg&&gg.demandLog)||[];
  const season=gg?gg.season:0, win=marketWindow(gg);
  return log.filter(r=>r.season===season&&recWindow(r)===win&&r.granted)
    .reduce((s,r)=>s+(VOICE_REQ_MIN[r.kind]||0),0);
}
/* 本窗口已谈成的要求个数 */
function demandGrantedCount(g){
  const gg=g||G;
  const log=(gg&&gg.demandLog)||[];
  const season=gg?gg.season:0, win=marketWindow(gg);
  return log.filter(r=>r.season===season&&recWindow(r)===win&&r.granted).length;
}
/* 1204.8c 窗口互斥（用户定案）：更衣室与转会市场，一个窗口只能走一条路。
   · 向母队提过条件（无论成败）= 选择了留队谈判 → 本窗口禁止示好其他球队。
     开口向俱乐部要东西，转头又去接触下家，更衣室里说不过去。
   · 接受转会 = 新人身份 → 本窗口禁止再向新东家提条件（年资/地位从零挣，
     表现分也不该带着上家的成绩单来谈判）。
   1205.0 P2c：判定升级为 (season, win) 双键 —— 夏窗与冬窗同属一个
   G.season，只按 season 过滤会把夏窗记录误判成冬窗已操作。
   老档记录无 win → recWindow 回落 'summer'，夏窗行为逐比特不变。 */
function demandMadeThisWindow(g){
  const gg=g||G;
  const season=gg?gg.season:0, win=marketWindow(gg);
  return ((gg&&gg.demandLog)||[]).some(r=>r.season===season&&recWindow(r)===win);
}
function transferredThisWindow(g){
  const gg=g||G;
  const season=gg?gg.season:0, win=marketWindow(gg);
  return ((gg&&gg.transferHistory)||[]).some(t=>t.season===season&&recWindow(t)===win);
}
/* 还能不能提这个要求（确定性预览，UI 与引擎共用同一判定）。
   返回 {ok,reason,...}；reason 与 makeDemand 的拒收口径一致。 */
function canDemand(g,kind){
  const gg=g||G;
  if(!VOICE_REQ_INFO[kind]) return {ok:false,reason:'badKind'};
  /* 1205.0 P2c：冬窗只受理「转会窗该办的事」（补强/续约加薪），
     且必须在窗口期内。战术倾斜与设施改善是季前工程。 */
  if(marketWindow(gg)==='winter'){
    if(WINTER_DEMAND_KINDS.indexOf(kind)<0) return {ok:false,reason:'winterKind'};
    if(!winterWindowOpen(gg)) return {ok:false,reason:'windowClosed'};
  }
  /* 1204.8c：本窗口已转会 → 新人身份，本窗口不能再向新东家提条件。
     放在最前：转会后哪怕旧记录没清干净，也一律拦下。 */
  if(transferredThisWindow(gg)) return {ok:false,reason:'moved'};
  if(kind==='facility'&&(gg.facilityTier||0)>=FACILITY_CAP&&(gg.medicalTier||0)>=1)
    return {ok:false,reason:'maxed'};
  if(kind==='payrise'&&payRiseMaxed(gg)) return {ok:false,reason:'maxed'};
  if(demandTriedOf(gg).indexOf(kind)>=0) return {ok:false,reason:'tried'};
  const v=voiceScore(gg);
  const min=VOICE_REQ_MIN[kind];
  if(v.total<min) return {ok:false,reason:'lowVoice',voice:v.total,min};
  if(demandGrantedCount(gg)>=demandCapOf(gg)) return {ok:false,reason:'noChance'};
  const spent=demandSpent(gg);
  if(spent+min>v.total) return {ok:false,reason:'noBudget',spent,left:v.total-spent,need:min};
  return {ok:true,voice:v.total,spent,left:v.total-spent,min,
    chance:demandChance(v.total,kind)};
}
/* ============================================================
   1205.11 P3 · 首季专属低门槛诉求「申请加练」（drill）
   ------------------------------------------------------------
   病因（报告 §7.5.1 / §7.8.10，1205.7 与 1205.10 两轮都复核过）：
   三身份首季话语权 29~34，四张卡门槛 40/40/55/55 ——
   **24/24 全部 lowVoice**，生涯经营层第一季集体不存在。
   1205.7 owner 裁决「不动任何数值，只做披露」，并留了一条判断：
     「若将来仍想让首季可提，唯一不破坏语义的路径是新增一个
       首季专属低门槛诉求，而不是下调现有四卡门槛。」
   本轮就是执行这条判断。**四卡门槛/分量/预算制全部 held_constant。**

   ------------------------------------------------------------
   ① 门槛 DRILL_REQ_MIN=25（取证：tools/_probe-p3-120511.js Q2）
        门槛   天才   弃子   中流   合计
        15     8/8    8/8    8/8    24/24   ← 等于无门槛，排除
        20     8/8    7/8    8/8    23/24   ← 仍近白送，排除
        **25   8/8    6/8    7/8    21/24** ← 选定
        30     8/8    5/8    5/8    18/24   ← 掉到 3/4，弃子/中流各 3 个够不到
        35     4/8    2/8    2/8     8/24   ← 回到「少数人才有」，没解决问题
        40     0/8    0/8    0/8     0/24   ← 与四卡同档，等于没新增
      取 25 的理由：它是**仍保留筛选**（3/24 拿不到，最差 seed 弃子 18.1）
      又能让多数首季可提的最小档。不是白送 —— 弃子 seed77/88（voice 18.1/21.9）
      与中流 seed77（23.5）照样点不动，得先踢出表现。

   ② 作用域：**只在第一个休赛期**（history.length===1）+ 只在夏窗。
      取证 Q3：第 2 个休赛期起 voice 已普遍 ≥40（天才 50.6 / 弃子 63.1 /
      中流 48.5），四卡自己就开了。若不限首季，这张卡就成了
      「全生涯第二条低门槛边」，越出原病因射程 —— 那正是 1205.7
      排除「门槛 40→32」的同一条理由。

   ③ 效果 DRILL_XP_MUL=1.06：谈成后**下一季**训练经验供给 ×1.06。
      定标（tools/_probe-p3b-120511.js Q9，PA_CAREER 守卫同源口径，
      6 seed × 三身份 × 18 季，只第 2 季生效）：
        候选        Δ峰值CA  Δ最高球  Δ季数  差距漂移  Δ次季球   P4四条界
        xp1.03       +0.8    +1.2    -0.1    +1.0     -0.1     ✗（越两条）
        **xp1.06     +0.3    +0.3    +0.3    +0.2     -0.2     ✓ 全绿**
        xp1.08       +0.1    +1.7    -0.2    +0.7     -0.2     ✗
        goal1.04     +1.1    +1.2    -0.1    -0.5     +0.7     ✗
        goal1.08     +1.2    +0.9    -0.2    +0.7     +1.1     ✗
        goal1.12     +0.3    +0.4    -0.4    +2.5     +1.3     ✗
      1.06 是唯一四条界全绿的档（Δ峰值≤2.0 / Δ最高球≤1.0 /
      Δ季数≤0.5 / 身份差距漂移≤0.5）。

      **诚实记录（owner 裁决接受）**：xp1.06 的**次季进球 −0.2**，
      即玩家提了这张卡，下一季进球不会变多。收益全在长生涯
      （峰值 +0.3、生涯 +0.3 季）。隔离测量（Q7）证明机制自身
      确实给了经验：同一 G 状态只调一次 doTraining，
      天才 Δxp 41.7→44.2（+2.5）、弃子 28.2→29.9（+1.7）、
      中流 6.1→6.5（+0.4），零 RNG、体能账本不动。
      次季进球没涨是下游随机流分岔的结果，不是机制没生效。
      → 卡面文案**必须**写明「这是长期投入，不是当季爆发」，
        禁止宣称「下季进球更多」。这条由守卫硬锁。

      为什么不选 goal1.04（次季 +0.7 可感知）：它把最高单季进球
      推高 1.2（越 P4 界），且把 I4 刚定到的身份差距 1.3 压到 0.8。
      「让首季有事可做」不值得用「抹平身份差异」来换。

   ④ 记录载体：**独立 G.drillLog，绝不写 demandLog**。
      取证 Q8 确证的连锁代价：demandMadeThisWindow 读 demandLog 的
      (season,win)，而 approachClub 第一道就是
      `if(demandMadeThisWindow) return {reason:'demandMade'}`。
      新卡若共用 demandLog，首季提加练 = **放弃全部转会机会**
      （实测天才 14 家 / 弃子 59 家 / 中流 79 家全部被拦）。
      1205.7 的核心披露正是「分量不够不等于无事可做：转会路线还开着」——
      共用载体会把那条出路亲手堵死，是净损失而不是新出路。
      独立载体实测：示好判定仍 ok，可签家数不变。
      同理**不占** demandSpent 预算、不占 demandCapOf 个数。

   ⑤ 随机纪律：canDrill / drillInfo / 预览全部确定性零 RNG。
      只有 makeDrill 真的提交时消耗一次 rnd()（与 makeDemand 同原则）。
      机制关闭（未谈成 / 非首季）时 drillXpMul 恒 1，
      整生涯逐比特 = 基线（守卫 B 章）。

   回滚：DRILL_REQ_MIN=999（卡永久不可提）或 DRILL_XP_MUL=1
      → 两个旋钮各自独立可回滚，整生涯逐比特复原。
   ============================================================ */
const DRILL_REQ_MIN=25;               /* 首季专属门槛（四卡 40/40/55/55 不动） */
const DRILL_XP_MUL=1.06;              /* 谈成后下一季训练经验供给 ×1.06 */
const DRILL_CHANCE_BASE=0.55;         /* 门槛处成功率（比四卡 0.45 宽 —— 这是低门槛小诉求） */
const DRILL_CHANCE_PER=0.012;         /* 每高 1 分 +1.2%（与 demandChance 同斜率） */
const DRILL_CHANCE_MAX=0.92;          /* 成功率封顶（与四卡同） */
const DRILL_REFUSE_REP=1;             /* 被拒掉的声望（四卡是 2；小诉求代价减半） */
/* 申请加练的元信息（UI 与引擎共用，避免两张皮） */
const DRILL_INFO={
  name:'申请加练', who:'主教练',
  desc:'向教练申请一份个人加练计划：训练之外多留半小时，练你自己的短板',
  effect:'下一季训练经验 +6%（只影响你自己，不动球队班底与球权）',
  long:'一季有效',
  /* 诚实披露：次季进球实测 −0.2，收益在长生涯。禁止写成当季爆发。 */
  honest:'这是长期投入，不是当季爆发 —— 下一季的进球数不会因此变多，收益体现在整段生涯的能力积累上。'
};
/* 本卡是否处于「首季专属窗口」：第一个休赛期 + 夏窗。
   history.length===1 = 刚踢完第一季、还没进第二季。 */
function drillFirstWindow(g){
  const gg=g||G;
  if(!gg) return false;
  return (gg.history||[]).length===1 && marketWindow(gg)==='summer';
}
/* 加练是否已在下一季生效（纯读，零 RNG）。
   drillOn 是**现算**的派生值：上一季谈成 → 本季生效，一季即失效。
   不存长效字段，避免老档带着永久加成。 */
function drillActive(g){
  const gg=g||G;
  if(!gg) return false;
  const log=gg.drillLog||[];
  /* 上一季（season-1）谈成的，在本季生效 */
  return log.some(r=>r&&r.granted&&r.season===gg.season-1);
}
/* 训练经验乘数（唯一作用点，doTraining 的 base 末尾）。
   未生效恒 1 —— 这是「机制关闭逐比特=基线」的保证。 */
function drillXpMul(g){
  return drillActive(g)?DRILL_XP_MUL:1;
}
/* 本休赛期是否已申请过（成败都算，与四卡 tried 同语义） */
function drillTried(g){
  const gg=g||G;
  const season=gg?gg.season:0;
  return ((gg&&gg.drillLog)||[]).some(r=>r&&r.season===season);
}
/* 加练成功率（确定性预览，与 makeDrill 同源） */
function drillChance(voice){
  if(voice<DRILL_REQ_MIN) return 0;
  return clamp(DRILL_CHANCE_BASE+(voice-DRILL_REQ_MIN)*DRILL_CHANCE_PER,
    DRILL_CHANCE_BASE,DRILL_CHANCE_MAX);
}
/* 能不能申请（确定性预览，UI 与引擎共用同一判定）。
   注意：**不读** demandSpent / demandCapOf / demandMadeThisWindow ——
   加练走独立通道，不占四卡预算、不封转会路线（见上方 ④）。 */
function canDrill(g){
  const gg=g||G;
  if(!gg||gg.retired) return {ok:false,reason:'badState'};
  if(!drillFirstWindow(gg)) return {ok:false,reason:'notFirst'};
  if(transferredThisWindow(gg)) return {ok:false,reason:'moved'};
  if(drillTried(gg)) return {ok:false,reason:'tried'};
  const v=voiceScore(gg);
  if(v.total<DRILL_REQ_MIN) return {ok:false,reason:'lowVoice',voice:v.total,min:DRILL_REQ_MIN};
  return {ok:true,voice:v.total,min:DRILL_REQ_MIN,chance:drillChance(v.total)};
}
/* 提交加练申请。消耗一次 rnd()（拦截全部在掷骰之前）。
   记录写**独立 drillLog**，绝不进 demandLog。 */
function makeDrill(g){
  const gg=g||G;
  const gate=canDrill(gg);
  if(!gate.ok) return gate;
  const v=voiceScore(gg);
  const chance=gate.chance;
  const roll=rnd();
  const granted=roll<chance;
  const rec={season:gg.season,voice:Math.round(v.total),
    chance:Math.round(chance*100),granted,club:myClubName(gg),win:'summer'};
  if(!granted){
    gg.rep=clamp((gg.rep||0)-DRILL_REFUSE_REP,0,100);
    rec.repLoss=DRILL_REFUSE_REP;
  }
  if(!Array.isArray(gg.drillLog)) gg.drillLog=[];
  gg.drillLog.push(rec);
  return {ok:true,granted,rec,chance,voice:v};
}
/* 四个要求的元信息（UI 与引擎共用同一份，避免两张皮） */
const VOICE_REQ_INFO={
  reinforce:{name:'要求补强',   who:'俱乐部', desc:'让俱乐部在这个窗口买人，补强你身边的班底',
    effect:'母队班底 +4~8 点（班底越厚买到的越少；累计上限 24，每季自然流失 3）', long:'长期资产'},
  payrise:  {name:'要求续约加薪', who:'俱乐部', desc:'把你的表现兑换成合同上的数字，重谈周薪',
    effect:'周薪 +15%~25%（受俱乐部顶薪与 400 千欧硬顶约束，转会清零）', long:'长期资产'},
  tactics:  {name:'要求战术倾斜', who:'主教练', desc:'让教练把进攻重心交给你，更多球权与终结机会',
    effect:'个人进球 +10%~12%，球队整体期望 ×0.98（仅本赛季）', long:'一季有效'},
  facility: {name:'要求改善设施', who:'俱乐部', desc:'升级训练与恢复基地；满级后可续建医疗中心',
    effect:'休息日恢复 +1.5% / 训练日 +1.0%（每级，累计 3 级）；满级后转医疗中心，31+ 属性流失减缓 15%', long:'长期资产'}
};
/* 提交一个要求。消耗一次机会（成功时）+ 一次掷骰。
   拒绝：不扣机会、掉 2 声望、该要求本休赛期作废（可改提另一个）。 */
function makeDemand(g,kind){
  const gg=g||G;
  const info=VOICE_REQ_INFO[kind];
  if(!info) return {ok:false,reason:'badKind'};
  /* 1204.8：全部准入判定收敛到 canDemand（UI 预览与提交同一口径）。
     它按顺序检查：满级/封顶 → 本季已提过 → 话语权门槛 → 个数上限 → 预算额度。
     所有拦截都在掷骰之前：不消耗 RNG、不写尝试记录。
     （1204.6 设施满级 / 1204.7 加薪封顶的「掷骰前拦截」纪律由此统一保证。） */
  const gate=canDemand(gg,kind);
  if(!gate.ok){
    /* 保留原有的诊断字段，UI 提示文案要用 */
    if(gate.reason==='maxed'&&kind==='facility')
      return {ok:false,reason:'maxed',facilityTier:gg.facilityTier||0,medicalTier:gg.medicalTier||0};
    if(gate.reason==='maxed'&&kind==='payrise')
      return {ok:false,reason:'maxed',salary:gg.salary,payCap:payCapOf(gg)};
    return gate;
  }
  const v=voiceScore(gg);
  const min=VOICE_REQ_MIN[kind];
  const chance=gate.chance;
  const roll=rnd();
  const granted=roll<chance;
  if(!Array.isArray(gg.demandTried)) gg.demandTried=[];
  gg.demandTried.push(kind);
  const rec={kind,name:info.name,season:gg.season,voice:Math.round(v.total),
    chance:Math.round(chance*100),granted,club:myClubName(gg),win:marketWindow(gg)};
  if(granted){
    /* 预算按门槛扣（记在 demandLog 里，demandSpent 现算，不另存字段）。
       demandLeft 保留为「剩余可提个数」，供旧 UI 与存档兼容读取。 */
    gg.demandLeft=Math.max(0,demandCapOf(gg)-demandGrantedCount(gg)-1);
    rec.budget=min;
    if(kind==='reinforce'){
      /* 1204.6：单次引援 4~8 点（旧 2~4）。对标真实转会窗：
         升超球队买人至少是「下一级别冠军队 → 本级别保级队」水平，
         一次窗口把班底从保级档抬进中下游（+4%~8% 进攻）。
         1205.2（第 5 问）：上下界改走 reinforceGainRange —— 已堆越多
         买到的越少（边际递减），去掉「无脑刷补强」的路径依赖。
         before=0 时仍是 4~8，首次引援与 stable 基线逐比特不变。 */
      const before=gg.clubBoost||0;
      const rg=reinforceGainRange(before);
      const add=ri(rg.lo,rg.hi);
      gg.clubBoost=clamp(before+add,0,REINFORCE_CAP);
      rec.gain=gg.clubBoost-before;
      rec.clubBoost=gg.clubBoost;
      rec.dimMul=rg.mul;   /* 供 UI 说明「这次为什么只买到这么点」 */
      /* 班底变了必须把补强灌进联赛表。
         夏窗（round=0）整体重建无副作用；冬窗（赛季中段）走就地更新，
         积分榜/已踢轮次/班底漂移全部保留（见 refreshClubStrength）。 */
      refreshClubStrength(gg);
    }else if(kind==='payrise'){
      /* 1204.8：薪资已是合同数字，谈成后直接改合同（不再走倍率）。
         涨幅 15%~25%，受俱乐部财力与硬顶钳制。 */
      const before=gg.salary||0;
      const add=PAYRISE_MIN+rnd()*(PAYRISE_MAX-PAYRISE_MIN);
      const cap=Math.min(SALARY_CEIL,clubTopPay(gg));
      gg.salary=Math.round(clamp(before*(1+add),0.8,cap)*10)/10;
      rec.gain=Math.round((gg.salary-before)*10)/10;
      rec.salary=gg.salary;
      rec.pct=before>0?Math.round((gg.salary/before-1)*100):0;
    }else if(kind==='tactics'){
      gg.tacticsTilt=true;
      rec.tilt=true;
    }else if(kind==='facility'){
      const before=gg.facilityTier||0;
      if(before<FACILITY_CAP){
        gg.facilityTier=clamp(before+1,0,FACILITY_CAP);
        rec.gain=gg.facilityTier-before;
        rec.facilityTier=gg.facilityTier;
      }else{
        /* 满级 → 建医疗中心（1204.7）：钱花在运动医学上，延缓老将衰退。 */
        gg.medicalTier=1;
        rec.medical=true;
        rec.medicalTier=1;
        rec.facilityTier=gg.facilityTier;
      }
    }
  }else{
    gg.rep=clamp((gg.rep||0)-VOICE_REFUSE_REP,0,100);
    rec.repLoss=VOICE_REFUSE_REP;
  }
  if(!Array.isArray(gg.demandLog)) gg.demandLog=[];
  gg.demandLog.push(rec);
  /* 1205.0 P2c：冬窗只够办一件事 —— 无论谈成还是被拒，窗口就此关闭。
     （夏窗沿用旧规则：被拒不扣机会，可改提另一个。） */
  if(rec.win==='winter') closeWinterWindow(gg);
  return {ok:true,granted,rec,chance,voice:v};
}
/* 这家俱乐部给得起的最高周薪（与 updateValue 同一口径，UI 预览共用） */
function payCapOf(g){
  const gg=g||G;
  return Math.min(SALARY_CEIL,clubTopPay(gg));
}
/* 加薪是否已无空间：合同周薪已顶到这家俱乐部给得起的天花板。
   留 0.5 千欧容差 —— 合同数字 round 到 0.1，避免「差 0.1 还能提」的抖动。
   1204.8：薪资合同化后不再有累计倍率上限，唯一的封顶就是俱乐部财力。 */
function payRiseMaxed(g){
  const gg=g||G;
  return (gg.salary||0)>=payCapOf(gg)-0.5;
}
/* 把当前补强点数灌进联赛表（保留集团洗牌与队名/队徽身份）。
   1205.0：整体重建会把**积分榜与已踢轮次**一起抹掉 —— 夏窗（round=0）
   无所谓，冬窗（赛季中段）就是灾难。所以有进度时改走就地更新：
   只重算玩家队的球队份额，其余队原样不动（班底漂移还在）。 */
function refreshClubStrength(g){
  const gg=g||G;
  if(!gg||!gg.league) return;
  const L=gg.league;
  if((L.round||0)>0){
    /* 赛季中段（冬窗补强）：就地重算玩家队，保留积分榜/赛程/漂移 */
    const me=L.teams[gg.clubIdx];
    if(me&&me.baseAtkRaw!=null){
      const rb=clamp(gg.clubBoost||0,0,REINFORCE_CAP)*REINFORCE_ATK_PER_PT;
      me.baseAtk=me.baseAtkRaw*(1+rb);
      me.baseDef=me.baseDefRaw/(1+rb);
      const wT=(typeof me.wTeam==='number')?me.wTeam:1;
      const wP=(typeof me.wPlayer==='number')?me.wPlayer:0;
      if(me.plAtk!=null&&wP){
        me.atk=Math.min(wT*me.baseAtk+wP*me.plAtk,MATCH_ATK_CAP);
        me.def=Math.max(wT*me.baseDef+wP*me.plDef,MATCH_DEF_FLOOR);
      }else{ me.atk=me.baseAtk; me.def=me.baseDef; }
      me.strength=me.atk/me.def;
      me.ca=Math.round(calcCA(gg)*0.95);
    }
    return;
  }
  const ranks=L.groupRanks||null;
  const promoted=!!gg.promotedThisSeason;
  gg.league=createLeague(gg.clubTier,gg.clubIdx,ranks,calcCA(gg),promoted,
    gg.clubName,gg.clubCrestKey,gg.clubBoost||0,gg.squadShift||null,narrativeCfg(gg).tierGapMul||1);
  if(gg.league.teams[gg.clubIdx]){
    gg.league.teams[gg.clubIdx].name=myClubName(gg);
    gg.league.teams[gg.clubIdx].ca=Math.round(calcCA(gg)*0.95);
  }
  applyClubBoost(gg);
}
/* 设施带来的恢复加成（读档兜底：老档无 facilityTier → 0，恢复率不变） */
function fitRecoverRest(g){
  const gg=g||G;
  return FIT_RECOVER_REST+clamp((gg&&gg.facilityTier)||0,0,FACILITY_CAP)*FACILITY_REST_PER_LV;
}
function fitRecoverTrain(g){
  const gg=g||G;
  return FIT_RECOVER_TRAIN+clamp((gg&&gg.facilityTier)||0,0,FACILITY_CAP)*FACILITY_TRAIN_PER_LV;
}

/* ============================================================
   转会新闻：官方通告 + 主教练 + 球迷 + 球员本人
   ------------------------------------------------------------
   双重决定语气：
   1) 方向（升/平/降）定基调
   2) 合同定位定热度——核心球员 = 官宣即头条（教练极高评价、球迷狂喜）；
      常规先发 = 积极但克制；有用一员 = 补深度（教练平淡、球迷无感）。
   1202.6：租借/归队/边缘球员已移除，只剩永久转会与续约。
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
  }
};
/* 球员本人发言按定位调整心态 */
const ROLE_SELF={
  key:['教练把话说到这个份上，我只能用表现回报。','这里需要我，我也需要这里，就这么简单。','我会承担起责任，这是我来这里的原因。'],
  starter:['我会争取一个主力位置，这是我的目标。','能来这里我很高兴，剩下靠训练说话。','竞争?我从来不怕竞争。'],
  squad:['能获得机会我就满足了，我会证明自己值得更多。','一步步来，先站稳脚跟。','哪怕从替补打起，我也没有问题。']
};

function buildTransferNews(o, mode){
  /* 1203.20：续约不是转会。acceptOffer 的 renew 分支已经写好语义正确的
     「续约快讯」（无 fromClub）。这里再加一道防御 —— 任何调用方拿续约
     报价来问，都原样交回那份新闻，绝不生成「加盟」+ 旧东家对照。
     （旧 bug：UI 无条件覆盖，续约被写成从初始队转会到当前队。） */
  if(o && o.kind==='renew'){
    if(G && G.lastTransferNews && G.lastTransferNews.kind==='renew') return G.lastTransferNews;
    return {kind:'renew', kicker:'续约快讯', title:`${G?G.name:''}与${o.club}续约`,
      sub:`${tierName(o.tier)} · 定位不变`, toClub:o.club, toTier:o.tier, lines:[]};
  }
  const club=o.club, tier=tierName(o.tier);
  const oldTier=G.clubTier;
  const dir = o.tier<oldTier ? 'up' : o.tier>oldTier ? 'down' : 'flat';
  const pool=NEWS_LINES[dir];
  /* 定位 id：从报价里的定位名反查（key/starter/squad） */
  const roleId=(Object.keys(ROLE_PLAN).find(k=>ROLE_PLAN[k].name===o.role))||'squad';
  const rolePool=ROLE_NEWS[roleId]||ROLE_NEWS.squad;
  const who=G.name;
  const lines=[];

  lines.push({who:'俱乐部官方', text:`${club}官方宣布：${who}正式加盟，双方签下一份长约。体检、签字、举起球衣——从今天起，他是这里的人。`});
  /* 主教练与球迷：方向基调 + 定位热度各出一半概率，
     核心球员时热度线必出（极积极），有用一员时基调线本身已平淡 */
  lines.push({who:'主教练', text:pick(roleId==='key'?rolePool.coach:(rnd()<0.5?rolePool.coach:pool.coach))});
  lines.push({who:'球迷', text:pick(roleId==='key'?rolePool.fans:(rnd()<0.5?rolePool.fans:pool.fans))});
  lines.push({who:who, text:pick(ROLE_SELF[roleId]||ROLE_SELF.squad)});
  /* Phase D 报纸排版：刊头要摆「旧东家 → 新东家」队徽对照。
     本函数在 acceptOffer 之后调用，G.clubTier 已是新级别 ——
     旧东家从 transferHistory 最后一条拿（acceptOffer 刚 push 的）。 */
  const hist=(G.transferHistory&&G.transferHistory.length)?G.transferHistory[G.transferHistory.length-1]:null;
  return {
    kind:o.kind||'contract',
    kicker:'转会快讯',
    title:`${who}加盟${club}`,
    sub:`${tier} · 球队承诺${o.role||'常规轮换'}定位`,
    fromClub:hist?hist.from:null,
    toClub:club, toTier:o.tier,
    lines
  };
}

/* ---------- 开档签约新闻（1203.9） ----------
   进入游戏先来一条「号外」：你的第一份职业合同。
   复用转会新闻的报纸卡结构（kicker/title/sub/lines），
   文案按出身区分——天才少年是刮彩票，豪门弃子是憋着劲，
   中流砥柱是建队核心。随机取自开档流，同 seed 同文案。 */
function buildDebutNews(g){
  const gg=g||G;
  const club=myClubName(gg), tier=tierName(gg.clubTier);
  const who=gg.name, pos=gg.position;
  const role=(ROLE_PLAN[gg.roleId]&&ROLE_PLAN[gg.roleId].name)||'常规先发';
  const lines=[];
  const story={
    genius:{
      official:`${club}官方宣布：${who}签下生涯第一份职业合同。${gg.age} 岁，${pos}——球探报告里那句「不属于这个级别」，从今天起由他自己来证明。`,
      coach:['这孩子眼睛里有一种东西，是教不出来的。','我们看过他所有的比赛录像，越看越觉得该早点下手。','别急着把他捧上天，先让他踢上球。'],
      fans:['听说青训营出了个怪物，就是签的这个？','这么年轻就敢给职业合同，管理层有点眼光。','先看看再说，别又是伤仲永。']
    },
    youth:{
      official:`${club}官方宣布：${who}正式加盟，双方签下一份长约。曾被豪门青训放弃的名字，如今在${tier}重新写下。`,
      coach:['被放弃不代表踢不出来，我们要的就是他这口气。','他训练里的狠劲，正是这支球队缺的。','过去的事翻篇了，在这里他从零开始。'],
      fans:['豪门不要的人，我们捡来看看。','这种憋着劲的球员，往往最能拼。','希望他能把那口气变成进球。']
    },
    hometown:{
      official:`${club}官方宣布：${who}正式加盟，双方签下一份长约。${gg.age} 岁的成熟${pos}，射术早已在低级别联赛验过货——体检、签字、举起球衣，从今天起他是这里的进攻核心。`,
      coach:['他不需要适应期，来了就能用，进攻就围绕他打。','我们缺的就是一个能把机会变成进球的人，现在有了。','他的跑位和射术，正是这套打法要的——核心位置给他留着。'],
      fans:['终于来了个会进球的！','这签约实在，来了就是扛旗的。','看过他的集锦，门前那一下真冷静——新赛季就靠他了。']
    }
  }[gg.origin]||{
    official:`${club}官方宣布：${who}正式加盟，双方签下一份长约。`,
    coach:['他会得到机会，位置得靠自己抢。'],
    fans:['先看看再说。']
  };
  lines.push({who:'俱乐部官方', text:story.official});
  lines.push({who:'主教练', text:pick(story.coach)});
  lines.push({who:'球迷', text:pick(story.fans)});
  /* 1204.8b：自述按实际起始定位取（天才=squad / 弃子=starter / 中流砥柱=key），
     不再硬编码 starter —— 否则核心加盟会说「争取主力位置」，口径穿帮。 */
  lines.push({who, text:pick(ROLE_SELF[gg.roleId]||ROLE_SELF.starter)});
  return {
    kind:'debut',
    kicker:'签约快讯',
    title:`${who}加盟${club}`,
    sub:`${tier} · ${pos} · 球队承诺${role}定位`,
    toClub:club, toTier:gg.clubTier,
    lines
  };
}

/* 报价 → 球队索引：优先用报价自带的 clubIdx（所有生成器都已携带）。
   旧实现按队名 indexOf 反查，玩家自定义队名（clubName）与联赛池名不一致时
   反查失败会静默落到第 0 支队。名字反查只作旧存档兜底。 */
function offerClubIdx(o){
  if(typeof o.clubIdx==='number' && o.clubIdx>=0 && o.clubIdx<=19) return o.clubIdx;
  const t=CLUB_TIERS.find(c=>c.tier===o.tier);
  const i=t?t.clubs.indexOf(o.club):-1;
  return i>=0?i:0;
}
function acceptOffer(idx){
  const o=G.offers[idx]; if(!o) return;
  const oldTier=G.clubTier;
  /* 1205.0 P2c：记录本次转会属于哪个窗口（冬窗转会不会占用夏窗额度） */
  const win=o.win||marketWindow(G);
  if(o.kind==='renew'){
    /* 续约：留在本队，涨薪，合同年限重置。
       1202.7：定位原样保留 —— 你没换队，核心身份不重置。 */
    G.salary=o.salary; G.contractYears=o.years;
    G.offers=[];
    G.lastTransferNews={
      kind:'renew',
      kicker:'续约快讯',
      title:`${G.name}与${o.club}续约`,
      sub:`${tierName(o.tier)} · ${ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:o.role}定位不变`,
      toClub:o.club, toTier:o.tier,
      lines:[
        {who:'俱乐部官方', text:`${o.club}官方宣布与${G.name}完成续约。谈判很顺利——双方都想把这段故事继续写下去。`},
        {who:'主教练', text:pick(['他在这里待得舒服，这是好事。','我们需要他留下来，位置也留给他。','续约不是终点，是我们计划的一部分。'])},
        {who:'球迷', text:pick(['留下就好。','别再传转会了。','这份合同值。','官宣比什么都强，安心了。'])},
        {who:G.name, text:pick(['我想在这里继续。','还有没打完的仗。','这里的人配得上我再拼几年。'])}
      ]
    };
    return;
  }
  /* 1202.6：租借/归队已移除，只剩续约与永久转会 */
  /* 永久转会 */
  /* 记录转会历史：一人一城成就以「生涯零转会」为准 */
  if(!Array.isArray(G.transferHistory)) G.transferHistory=[];
  G.transferHistory.push({season:G.season, from:G.clubName||clubName(G.clubTier,G.clubIdx),
    to:o.club, kind:o.kind, win});
  /* 1204.6：newClub 只由永久转会写入 —— 这是「一人一城」的唯一反例。
     随队升降级不算换队（见 advanceSeason），成就与年资口径一致。 */
  const mvSummary=G.history.find(h=>h.season===G.season);
  if(mvSummary) mvSummary.newClub=o.club;
  G.clubTier=o.tier; G.clubName=o.club;
  G.clubIdx=offerClubIdx(o);
  /* 1203.19：转会 = 身份变更，队徽键跟着新东家走（与随队升降级不同） */
  G.clubCrestKey=o.tier+'-'+G.clubIdx;
  G.salary=o.salary; G.contractYears=o.years;
  G.rep=clamp(G.rep+(o.tier<oldTier?8:2),0,100);
  /* 1204.4：转会 = 更衣室从零开始。年资清零 → 话语权的 30 分年资分归零；
     在新东家你既不是老臣、也还没拿到队内地位，得重新挣。
     这正是用户要的「转会代价可感」：示好能换来高薪，但换来的是新人身份。
     设施等级与补强点数属于**旧俱乐部的资产**，一并留在旧东家。 */
  G.tenureSeasons=0;
  G.clubBoost=0;
  G.tacticsTilt=false;
  G.facilityTier=0;
  G.medicalTier=0;
  /* 1204.8c：更衣室交涉记录也留在旧东家 —— 新窗口不能操作。
     canDemand 的 transferredThisWindow 判定读 transferHistory（上面刚 push），
     这里物理清空是双保险：旧东家谈成的补强/加薪/倾斜不该带进新更衣室。 */
  G.demandTried=[];
  G.demandLog=[];
  G.demandLeft=VOICE_BUDGET_MAX_REQ;
  /* 1205.11 P3：加练计划是**旧教练**批的，换更衣室即作废。
     与 demandLog 同理清空。注意加练只在首季可提，而首季转会同属
     第一个休赛期 —— 若不清，玩家「先申请加练再转会」就能把
     旧东家的加成带到新东家，等于绕过「新人身份从零挣」的语义。 */
  G.drillLog=[];
  /* 1204.8：新东家给的是 o.salary（上面已写入），合同薪资就此换掉。 */
  delete G.salaryBonus;   /* 1204.7 遗留字段，合同化后不再使用 */
  /* 1205.0 P2c：冬窗转会发生在赛季中段 —— 必须记住已踢轮次，
     否则新联赛 round=0 而 viewRound=19，积分榜与赛程全部错位。 */
  const playedRounds=(typeof viewRound==='number')?viewRound:0;
  /* 换队后必须重建联赛：积分榜、赛程、球迷态度、排名都指向新球队；
     否则数据面板的「联赛排名」还在读旧联赛的旧队，赛季结算也会对不上。 */
  resetSquadShift(G);   /* 换了联赛池子（或至少换了身份）→ 班底偏移重来 */
  /* 1205.1 P3：转会 = 换更衣室。袖标留在旧东家（袖标是队内地位，不是个人荣誉），
     挂牌状态一并清除（你已经走了，旧东家的名单与你无关）；
     新东家的教练是另一个人 —— 重新掷一位（这是玩家真实动作，消耗主流合理）。
     管理层目标与半程约谈标记清零：新东家不会拿旧东家的承诺考核你。 */
  G.captain=null;
  G.boardListed=false;
  G.boardGoal=null;
  G.boardTalk=null;
  G.boardTalkPending=null;
  G.boardTalkDone=false;
  G.boardExpectSeason=-1;
  G.boardLegend=false;   /* 1205.18 C4a：换队重置传奇压力（新东家从头证明） */
  if(narrativeCfg(G).coachSystem){
    G.coach=rollCoach(G,0);
    pushEvent(G,{type:'coachChange',season:G.season,round:viewRound||0,
      text:`新东家的主教练是${G.coach.name}，打法${COACH_STYLE_BY_ID[G.coach.style].name}。一切从头证明自己。`});
  }else G.coach=null;
  /* 1205.0c：伤病是「你这个人」的状态，跟着你走 —— 换队不清伤、不重置预算
     （预算按季不按队）。新东家的队医接手同一份康复计划。 */
  G.league=createLeague(G.clubTier, G.clubIdx, null, calcCA(G), false, G.clubName, G.clubCrestKey,
    0, G.squadShift, narrativeCfg(G).tierGapMul||1);
  if(G.league.teams[G.clubIdx]){
    G.league.teams[G.clubIdx].name=G.clubName;
    G.league.teams[G.clubIdx].ca=Math.round(calcCA(G)*0.95);
  }
  if(playedRounds>0){
    /* ---- 冬窗加盟：把新东家「没有你」的前半程补出来 ----
       新俱乐部的前 19 轮是**没有你**踢的，所以补赛程时必须把球员份额
       摘掉（wPlayer=0），只用球队基本盘跑 AI 泊松 —— 否则等于凭空
       给新东家前半程也加上了你的贡献，积分榜虚高。
       补完再把真实的混合份额装回去，后半程你才真正上场。
       这是玩家真实动作（签字转会），消耗主流是应该的；
       夏窗路径 playedRounds=0，整段跳过，基线逐比特不变。 */
    const me=G.league.teams[G.clubIdx];
    const keep={plAtk:me.plAtk,plDef:me.plDef,wTeam:me.wTeam,wPlayer:me.wPlayer,
      atk:me.atk,def:me.def,pForm:me.pForm};
    me.plAtk=null; me.plDef=null; me.wTeam=1; me.wPlayer=0;
    me.atk=me.baseAtk; me.def=me.baseDef; me.pForm=null;
    for(let r=0;r<playedRounds&&r<G.league.schedule.length;r++)
      leaguePlayRound(G.league,r,null);
    Object.assign(me,keep);
    me.name=G.clubName;
    applyClubBoost(G);
    /* 轮次指针留在原地：你从第 playedRounds+1 轮开始为新东家出场 */
    G.viewRound=playedRounds;
    G.midSeasonTransfer=playedRounds;
    /* 个人赛季数据**不清零**：那 19 轮的进球助攻是你踢出来的，
       不会因为换了球衣就消失（真实足坛同季转会个人数据累计）。
       但「在这家队的表现」要重置 —— 见下方 perfAvg/lowStreakLog。 */
  }else{
    G.midSeasonTransfer=0;
  }
  /* 1203 Phase C：换队后重建杯赛签表 —— 你代表新东家踢杯赛，
     旧签表里那支队已经和你无关。社区盾资格按新东家判定。 */
  G.cupLog=[];
  initCups(G);
  /* 冬窗加盟：新东家的杯赛已经踢过几轮了，把进度追平到当前周。
     cupCatchUp 内部快照/恢复 rngState（随机流隔离），不会污染后续序列。 */
  if(playedRounds>0) cupCatchUp(G,playedRounds);
  /* 1202.7：起始定位 = 报价承诺的定位（谈判层已移除，承诺即起点）。
     之后的升降纯靠在新球队的表现（checkRoleChange）。 */
  if(o.role) G.roleId=Object.keys(ROLE_PLAN).find(k=>ROLE_PLAN[k].name===o.role)||G.roleId;
  /* 换队后表现记录清零：近 5 场评分窗 / 近期均分都是「在这家队的表现」，
     不带上家的数据；冷却与待弹谈话一并重置。 */
  G.perfAvg=0;
  G.lowStreakLog=[];
  G.roleChangeCd=0;
  G.roleTalk=null;
  G.offers=[];
  /* 1205.0 P2c：转会即关窗（冬窗只够办一件事） */
  if(win==='winter') closeWinterWindow(G);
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
  /* 1205.2 · 第 4 问：英冠升级即夺冠。
     ------------------------------------------------------------
     根因：本函数由 ui.js finishSeason 在 advanceSeason **之后**调用，
     而 advanceSeason 里 `G_.clubTier--` 已经发生。于是「英冠夺冠 → 升英超」
     这一季读到的 G.clubTier 已是 1，旧写法
       if(ctx.trophy && G.clubTier===1) add('top_tier_champ')
     把英冠冠军误判成英超冠军。12 seed ×10 季实测：8 个「夺冠且升级」季里
     5 个误解锁「顶级联赛冠军」（seed 31337/999/4242/555/8080）。

     修法：奖杯语义一律以**赛季所在级别**为准 —— ctx.trophyTier 由调用方
     从 seasonSummary.tier 传入（那是 advanceSeason 在自减之前写下的快照）。
     缺省时退回 G.clubTier，保持老调用方（测试/未来的自动推进）行为不变。

     注意 star5 / big_club **不改**：它们的语义是「现在效力英超」，
     升级后确实已在英超，读自减后的 clubTier 是对的。
     只有「这一季赢了哪个级别」必须锚赛季级别。 */
  const trophyTier=(typeof ctx.trophyTier==='number'&&ctx.trophyTier>0)?ctx.trophyTier:G.clubTier;
  if(ctx.trophy && trophyTier===1) add('top_tier_champ');
  if(ctx.promoted) add('promoted');
  const st=caStars(calcCA(G));
  if(st>=4) add('star4');
  /* 家喻户晓：5★ + 效力英超（第一级别） */
  if(st>=5 && G.clubTier===1) add('star5');
  if(G.clubTier===1) add('big_club');
  /* 球王附体：生涯 150 球 + 150 助攻 */
  if(G.careerStats.goals>=150 && G.careerStats.assists>=150) add('career_50');
  /* 一人一城：生涯只效力过一支球队（零永久转会）。
     1204.6：随队升降级仍是同一家俱乐部，不再算换队 ——
     newClub 只由 acceptOffer 的永久转会写入（老档的升降级标记
     已在 migrateSave 里清除），金字塔世界里这个成就终于可达成。 */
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
/* 1205.12 F3：存档格式显式版本号。
   病因（tools/_probe-f2-120512.js Q5）：migrateSave 一直靠**字段嗅探**
   判断老档（有没有 drillLog / maturityBreaks / seasonGrade…），
   存档里没有版本字段 —— 新增字段时无法区分「老档没这个字段」与
   「新档这个字段被清成空」。显式版本号让迁移有明确依据。
   取值 = 当前发版号（与 index.html ?v= 同源），只增不减。
   老档无此字段 → migrateSave 视为 0（史前档），逐字段兜底照旧跑。 */
const SAVE_VERSION=2026120519100;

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
  G.saveVersion=SAVE_VERSION;       /* 1205.12 F3 */
  try{ localStorage.setItem(slotKey(s), JSON.stringify(G)); return true; }catch(e){ return false; }
}
/* 读档后恢复赛程与轮次：优先用存档里的 viewRound，旧档退回积分榜已踢轮数 */
function restoreSeason(){
  if(!G) return;
  fixtures=genFixture(G);
  const saved=(typeof G.viewRound==='number')?G.viewRound:(G.league?G.league.round:0);
  viewRound=clamp(Math.round(saved),0,fixtures.length);
  /* 1204.6：退役档只回看，不补杯赛进度 —— cupCatchUp 会替玩家把
     「已经过去的周」AI 模拟掉，退役生涯的杯赛战绩不该在读档时被改写。
     赛程与轮次仍恢复（生涯/数据面板要读），但赛季不再推进。 */
  if(G.retired) return;
  /* 1203 Phase C：杯赛进度追平。旧档刚迁移出的新签表 roundIdx=0，
     但赛季可能已踢到第 20 轮 —— 把「已经过去的周」自动补完，
     否则玩家会在第 20 轮被要求补打第 2 周的资格赛。 */
  cupCatchUp(G);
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

/* ============================================================
   1205.12 F3：存档 JSON 导出 / 导入（引擎侧纯函数，UI 只做文件 IO）
   ------------------------------------------------------------
   病因：存档只在 localStorage —— 换设备 / 清缓存即丢档，且
   saveGame 失败只 return false，24 个调用点无一检查（静默丢档）。
   手法：引擎出「序列化 / 校验 / 落槽」三个纯函数，UI 只负责
   Blob 下载与 FileReader 读取。校验全部在引擎，便于守卫直接测。
   零 RNG、不触碰任何模拟逻辑 —— 引擎的改动只是新增函数与一个字段。
   ============================================================ */
/* 导出：把某槽（或当前 G）序列化成带格式标记的 JSON 文本。
   envelope 让导入端能一眼认出「这是本游戏的存档」而不是任意 JSON。 */
const SAVE_EXPORT_TAG='football_life_save';
function exportSaveText(slot){
  const s=(typeof slot==='number')?slot:(G?G.saveSlot:null);
  let raw=null;
  if(s!=null&&s>=1&&s<=SAVE_SLOTS){
    try{ raw=localStorage.getItem(slotKey(s)); }catch(e){ raw=null; }
  }
  /* 槽里还没有（刚开档未存）→ 用当前 G，但先补齐存档字段 */
  if(!raw&&G){
    const snap=JSON.parse(JSON.stringify(G));
    snap.viewRound=viewRound;
    snap.savedAt=Date.now();
    snap.saveVersion=SAVE_VERSION;
    raw=JSON.stringify(snap);
  }
  if(!raw) return null;
  let obj;
  try{ obj=JSON.parse(raw); }catch(e){ return null; }
  return JSON.stringify({tag:SAVE_EXPORT_TAG,version:SAVE_VERSION,exportedAt:Date.now(),save:obj});
}
/* 导入校验：只读，不落盘。返回 {ok,reason,info} 让 UI 先给预览再确认。
   拒绝一切非本游戏格式；未来版本号高于当前也拒（避免旧客户端读新档）。 */
function inspectSaveText(text){
  if(typeof text!=='string'||!text.trim()) return {ok:false,reason:'empty'};
  let obj;
  try{ obj=JSON.parse(text); }catch(e){ return {ok:false,reason:'badJson'}; }
  if(!obj||typeof obj!=='object') return {ok:false,reason:'badJson'};
  /* 允许裸存档（老导出/手工拷的 G），但必须有 name+season 才认 */
  const isEnv=obj.tag===SAVE_EXPORT_TAG;
  const save=isEnv?obj.save:obj;
  if(!save||typeof save!=='object') return {ok:false,reason:'noSave'};
  if(typeof save.name!=='string'||!save.name) return {ok:false,reason:'notSave'};
  if(typeof save.season!=='number'||save.season<1) return {ok:false,reason:'notSave'};
  const ver=Number(save.saveVersion)||0;
  if(ver>SAVE_VERSION) return {ok:false,reason:'tooNew'};
  const pos=(POS_MIGRATE[save.position])?POS_MIGRATE[save.position]:(save.position||'—');
  const tier=(typeof save.clubTier==='number'&&save.clubTier>=1&&save.clubTier<=5)?save.clubTier:3;
  const idx=(typeof save.clubIdx==='number'&&save.clubIdx>=0&&save.clubIdx<=19)?save.clubIdx:0;
  return {ok:true,reason:'ok',info:{
    name:save.name, position:pos, season:Math.round(save.season),
    age:save.age||16, club:clubName(tier,idx), tier,
    retired:!!save.retired, savedAt:save.savedAt||0, version:ver
  }};
}
/* 落槽：走与 loadGame 完全相同的 migrateSave 路径（不另开一条迁移）。
   成功后**不自动读档** —— 由 UI 决定是否切过去，避免导入即覆盖当前进度。 */
function importSaveText(text,slot){
  const chk=inspectSaveText(text);
  if(!chk.ok) return {ok:false,reason:chk.reason};
  const s=Number(slot);
  if(!(s>=1&&s<=SAVE_SLOTS)) return {ok:false,reason:'badSlot'};
  let obj;
  try{ obj=JSON.parse(text); }catch(e){ return {ok:false,reason:'badJson'}; }
  const save=(obj.tag===SAVE_EXPORT_TAG)?obj.save:obj;
  try{
    /* 迁移一次再存：槽里落的永远是当前格式，下次读档不必重复迁移 */
    const migrated=migrateSave(JSON.parse(JSON.stringify(save)));
    migrated.saveVersion=SAVE_VERSION;
    localStorage.setItem(slotKey(s),JSON.stringify(migrated));
    return {ok:true,reason:'ok',info:chk.info};
  }catch(e){ return {ok:false,reason:'writeFail'}; }
}

/* 旧键 → 新键（属性体系第 4 版：身体4/技术4/精神4）
   老档里没有的属性用近义键补，缺失则按 6 兜底。
   门将键（diving/reflexes/handling/command/kicking）已删：
   五位置体系没有门将，这些映射目标键不在任何 ATTRS_BY_POS 里，永远查不到。 */
const ATTR_KEY_MAP={
  attack:'finishing', finishing:'finishing', defense:'strength', physical:'strength',
  communication:'teamwork',
  positioning:'positioning', offball:'offball', dribbling:'dribbling', technique:'technique',
  passing:'passing', crossing:'passing', vision:'vision', decisions:'decisions',
  composure:'composure', pace:'pace', acceleration:'pace', stamina:'stamina',
  aerial:'heading',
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
  /* 旧角色 id → 新角色 id（角色重命名，所有版本的老档都要跑）
     1203.17：伪九号并入拖后中锋、边前腰并入边锋（13→11 角色）。
     注意 creator9/playmaker 直接指向最终 id —— 这是单级映射，
     若仍指向 false9/wideAM 会因目标角色已删除而失效。 */
  const ROLE_RENAME={creator9:'target',playmaker:'winger',false9:'target',wideAM:'winger',
    defensiveW:'winger',orchestrator:'AM',destroyer:'DM'};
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
          /* 旧档 composure 可能缺失：先兜底再相加。
             旧写法 (vision+composure||vision) 因 + 优先于 || 语义错误 */
          const comp=(typeof S.attr.composure==='number')?S.attr.composure:S.attr.vision;
          S.attr[k]=clamp(Math.round((S.attr.vision+comp)/2),3,16);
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
        /* 1203.17：technique 补进推断表 —— GUESS 只在权重前三
           （finishing/pace/technique）里查表，技术型前锋正是融合后的
           拖后中锋画像（旧表 passing/flair 权重进不了前三，等于死条目） */
        前锋:{finishing:'poacher',heading:'target',offball:'poacher',passing:'target',dribbling:'target',flair:'target',technique:'target',strength:'target',jumping:'target'},
        边锋:{dribbling:'insidef',pace:'insidef',finishing:'insidef',passing:'winger',flair:'winger',stamina:'winger'},
        中场:{passing:'AM',finishing:'AM',stamina:'box2box',strength:'box2box',tackling:'DM',decisions:'DM',workrate:'box2box',teamwork:'AM'},
        边后卫:{pace:'wingback',stamina:'wingback',tackling:'fullback',decisions:'fullback',positioning:'fullback'},
        后卫:{passing:'ballplaying',composure:'ballplaying',tackling:'stopper',strength:'stopper',pace:'stopper',jumping:'stopper',positioning:'ballplaying',aggression:'stopper'}
      }[S.position]||{};
      S.fieldRoleId=GUESS[best]||((ROLES_BY_POS[S.position]||[])[0]||{}).id||null;
    }
    /* 1202.6：「不参与」已移除，旧档默认改主罚手 */
    if(!S.spTask || S.spTask==='none') S.spTask='taker';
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
  /* 1204.6：清除旧版「升降级 = 换俱乐部实体」的 newClub 误标。
     旧 advanceSeason 把每次升降级都写进 history.newClub，导致
     「一人一城」永不解锁、年资逢升降级就清零。新语义下 newClub
     只属于永久转会 —— 凡能在 transferHistory 里找到同季记录的保留，
     其余（升降级标记）一律清除。没有转会史的生涯直接全清。 */
  if(Array.isArray(S.history)){
    S.history.forEach(h=>{
      if(h&&h.newClub&&!S.transferHistory.some(t=>t.season===h.season)) delete h.newClub;
    });
  }
  if(!Array.isArray(S.lowStreakLog)) S.lowStreakLog=[];
  /* 1204.2：主动示好字段兜底（旧档没有 → 给满 3 次机会，记录清空） */
  if(typeof S.approachesLeft!=='number') S.approachesLeft=APPROACHES_PER_OFFSEASON;
  if(!Array.isArray(S.approachLog)) S.approachLog=[];
  /* 1204.4：话语权字段兜底。老档没有这些字段 → 全部给零值：
     年资从读档后的下一季开始攒（不追溯补发，否则老档白拿 30 分），
     设施/补强/倾斜都是 0 → 恢复率与球队强度与旧版完全一致。
     要求机会给满 1 次，让老档玩家进休赛期就能用上新功能。 */
  if(typeof S.tenureSeasons!=='number') S.tenureSeasons=0;
  S.tenureSeasons=clamp(Math.round(S.tenureSeasons),0,VOICE_TENURE_MAX/VOICE_TENURE_PER_SEASON);
  if(typeof S.demandLeft!=='number') S.demandLeft=VOICE_DEMANDS_PER_OFFSEASON;
  S.demandLeft=clamp(Math.round(S.demandLeft),0,VOICE_DEMANDS_PER_OFFSEASON);
  if(!Array.isArray(S.demandTried)) S.demandTried=[];
  if(!Array.isArray(S.demandLog)) S.demandLog=[];
  if(typeof S.clubBoost!=='number') S.clubBoost=0;
  S.clubBoost=clamp(Math.round(S.clubBoost),0,REINFORCE_CAP);
  if(typeof S.facilityTier!=='number') S.facilityTier=0;
  S.facilityTier=clamp(Math.round(S.facilityTier),0,FACILITY_CAP);
  /* 1204.7：医疗中心兜底。老档没有 → 0，衰退概率与旧版逐比特一致。 */
  if(typeof S.medicalTier!=='number') S.medicalTier=0;
  S.medicalTier=clamp(Math.round(S.medicalTier),0,1);
  /* 1204.7：叙事风格兜底。老档没有 → stable，引擎行为与 1204.6 逐比特一致。
     未实装的档位（drama/brutal）也回落 stable，避免开出空模式。 */
  if(!NARRATIVE[S.narrative]||!NARRATIVE[S.narrative].enabled) S.narrative=NARRATIVE_DEFAULT;
  /* 1205.0 P2：班底漂移 / 伤病 / 冬窗的存档兜底。
     老档全部补「无效果」初值 —— stable 档读回来与 1204.x 逐比特一致。
     非 stable 档的偏移量做长度与钳制校验（存档被手改也不会让联赛跑飞）。 */
  if(!Array.isArray(S.squadShift)||S.squadShift.length!==20) S.squadShift=new Array(20).fill(0);
  S.squadShift=S.squadShift.map(v=>clamp(Math.round(+v||0),-SQUAD_DRIFT_CAP,SQUAD_DRIFT_CAP));
  if(!NARRATIVE[S.narrative].squadDrift) S.squadShift=new Array(20).fill(0);
  /* 1205.0c：球队伤病系统已移除 —— 老档的 injuries/injuryBudget/injuryNews
     一律清除；球员伤病状态做结构校验（周数钳在 1~8，防手改存档跑飞）。
     stable 档恒 null，读回来与 1204.x 逐比特一致。 */
  delete S.injuries; delete S.injuryBudget;
  /* 旧 P2b 的 injuryNews 是数组（每周播报）；新结构是 {fresh,recovered}。
     数组一律清除；未报告的 fresh 也清 —— 跨版本读档不该突然弹一份旧伤报告。 */
  if(Array.isArray(S.injuryNews)) S.injuryNews=null;
  else if(S.injuryNews&&typeof S.injuryNews==='object'){
    if(S.injuryNews.fresh&&!S.injuryNews.fresh.reported) S.injuryNews.fresh=null;
    if(!S.injuryNews.fresh&&!S.injuryNews.recovered) S.injuryNews=null;
  }else if(S.injuryNews!=null) S.injuryNews=null;
  if(!NARRATIVE[S.narrative].injuryEvents){ S.playerInjury=null; S.injuryNews=null; S.injuryQuota=0; }
  else{
    const pi=S.playerInjury;
    if(pi&&typeof pi==='object'&&pi.weeks>0){
      pi.weeks=clamp(Math.round(pi.weeks),1,8);
      pi.total=clamp(Math.round(pi.total||pi.weeks),pi.weeks,8);
      pi.minor=!!pi.minor;
      if(typeof pi.name!=='string') pi.name='肌肉拉伤';
      if(typeof pi.note!=='string') pi.note='队医建议休战几周，别硬撑。';
      pi.reported=!!pi.reported;
      S.playerInjury=pi;
    }else S.playerInjury=null;
    if(typeof S.injuryBudgetPlayer!=='number') S.injuryBudgetPlayer=PLAYER_INJURY_BUDGET*(NARRATIVE[S.narrative].injuryBudgetMul||1);
    S.injuryBudgetPlayer=clamp(S.injuryBudgetPlayer,0,PLAYER_INJURY_BUDGET*(NARRATIVE[S.narrative].injuryBudgetMul||1));
    /* 1205.2：本季伤病配额（drama 0/1/2）。老档没有这个字段 ——
       **不掷骰**，按剩余预算上取整兜底（读档路径零 RNG 的铁律，
       与 ensureCoach 那种「一次性状态补齐」不同：配额可以从预算推出来，
       不需要新的随机）。手改存档的非法值一律钳回 [0, 预算]。 */
    if(typeof S.injuryQuota!=='number') S.injuryQuota=Math.ceil(S.injuryBudgetPlayer);
    S.injuryQuota=clamp(Math.round(S.injuryQuota),0,Math.max(0,Math.ceil(S.injuryBudgetPlayer)));
  }
  if(!('injuryNews' in S)) S.injuryNews=null;
  /* 1205.1 P3：教练 / 管理层 / 袖标的存档兜底。
     ------------------------------------------------------------
     老档（1205.0x 及更早）没有这些字段。分两种情况：
       · stable 档 → 全部清空，读回来与 1204.x 逐比特一致（零 RNG）；
       · drama/brutal 老档 → **补一位教练**，但不追溯补发袖标/挂牌/目标
         （那需要历史名次与年资轨迹，追溯等于凭空发奖）。
     注意 ensureCoach 会掷骰 —— 这是读档路径的一次性状态补齐，
     与 migrateSave 里既有的 createLeague 重建同性质，不进预览路径。
     教练结构做严格校验（风格必须是已知 id，数值钳制防手改跑飞）。 */
  if(!NARRATIVE[S.narrative].coachSystem){
    S.coach=null; S.boardTalk=null; S.boardGoal=null;
    S.boardTalkDone=false; S.boardListed=false; S.captain=null;
    S.boardLegend=false;   /* 1205.18 C4a：stable 无教练系统 → 传奇压力恒清 */
    S.pendingCoachNews=[]; S.boardTalkPending=null;
  }else{
    const c=S.coach;
    if(c&&typeof c==='object'&&COACH_STYLE_BY_ID[c.style]){
      if(typeof c.name!=='string'||!c.name) c.name='徐建国';
      c.tenure=clamp(Math.round(c.tenure||1),1,40);
      c.seasons=clamp(Math.round(c.seasons||0),0,40);
      c.trust=clamp(Math.round(c.trust||COACH_TRUST_BASE),0,100);
      c.badSeasons=clamp(Math.round(c.badSeasons||0),0,COACH_SACK_PATIENCE);
      S.coach=c;
    }else S.coach=rollCoach(S,0);
    /* 袖标：结构校验 + 资格复核（年资/定位不够就摘，不凭空保留） */
    if(S.captain&&typeof S.captain==='object'
       &&(S.tenureSeasons||0)>=CAPTAIN_TENURE_MIN&&S.roleId==='key'){
      S.captain={season:clamp(Math.round(S.captain.season||S.season),1,99),
        round:clamp(Math.round(S.captain.round||0),0,38)};
    }else S.captain=null;
    S.boardListed=!!S.boardListed;
    S.boardTalkDone=!!S.boardTalkDone;
    /* 未报告的约谈跨版本不弹（与伤病报告同纪律） */
    if(S.boardTalk&&(!S.boardTalk.reported)) S.boardTalk=null;
    if(S.boardTalkPending) S.boardTalkPending=null;
    if(S.boardGoal&&typeof S.boardGoal==='object'){
      S.boardGoal.target=clamp(Math.round(S.boardGoal.target||10),1,20);
      S.boardGoal.from=clamp(Math.round(S.boardGoal.from||10),1,20);
      S.boardGoal.expect=clamp(Math.round(S.boardGoal.expect||12),1,20);
      if(S.boardGoal.season!==S.season) S.boardGoal=null;
    }else S.boardGoal=null;
    if(!Array.isArray(S.pendingCoachNews)) S.pendingCoachNews=[];
    /* 跨版本读档不弹旧的换帅/袖标提示（那些是「当时」的事） */
    S.pendingCoachNews=[];
  }
  if(typeof S.boardExpectSeason!=='number') S.boardExpectSeason=-1;
  if(typeof S.boardExpectPos!=='number') S.boardExpectPos=0;
  S.boardLegend=!!S.boardLegend;   /* 1205.18 C4a：老档无此字段 → false */
  S.winterUsed=!!S.winterUsed;
  if(typeof S.midSeasonTransfer!=='number') S.midSeasonTransfer=0;
  S.midSeasonTransfer=clamp(Math.round(S.midSeasonTransfer),0,38);
  /* 老档的窗口记录没有 win 标记 → 一律视为夏窗（recWindow 已兜底），
     这里显式补上，避免同一份存档在不同版本里口径漂移。 */
  ['approachLog','demandLog','transferHistory'].forEach(k=>{
    if(Array.isArray(S[k])) S[k].forEach(r=>{ if(r&&!r.win) r.win='summer'; });
  });
  S.tacticsTilt=!!S.tacticsTilt;
  /* 1204.8：薪资合同化。1204.7 的 salaryBonus 倍率字段废弃并清除 ——
     老档若带着它，把倍率一次性折算进合同薪资（保护玩家已谈到的待遇），
     之后删除字段。marketSalary 是派生的市场参考价，读档后重算即可。 */
  if(typeof S.salaryBonus==='number'&&S.salaryBonus>0){
    const cap=Math.min(SALARY_CEIL,clubTopPay(S));
    S.salary=Math.round(clamp((S.salary||0)*(1+clamp(S.salaryBonus,0,1)),0.8,cap)*10)/10;
  }
  delete S.salaryBonus;
  if(typeof S.marketSalary!=='number') S.marketSalary=0;
  /* 1204.8b：出身改名（临门一脚→中流砥柱）。duty 存的是出身名快照，
     老档还写着旧名 —— 按 origin id 刷新。定位/合同等其余字段原样保留：
     改名不该动玩家已经踢出来的地位。 */
  if(S.origin){
    const og=ORIGIN_OPTIONS.find(o=>o.id===S.origin);
    if(og) S.duty=og.name;
  }
  /* 1202.7：周期谈判层移除 —— 旧档的周期评分/沟通状态/保位标记清掉，
     补上纯表现驱动的冷却与待弹谈话字段。定位本身原样保留。
     1205.1 P3 注意：这里**不能** delete S.coach —— 上面 P3 段刚按
     coachSystem 补好/校验过教练实体（drama/brutal 老档靠它补教练）。
     旧周期谈判的 coach 字段与 P3 教练实体同名，但 P3 段已把非法结构
     重建为合法实体，此处再删等于把刚补的教练又抹掉（读档后 coach 恒空）。
     coachCycle / coachRoleStale / roleDemoted 仍是旧周期字段，照删。 */
  delete S.cycleRatings; delete S.coachCycle;
  delete S.coachRoleStale; delete S.roleDemoted;
  if(typeof S.roleChangeCd!=='number') S.roleChangeCd=0;
  if(!('roleTalk' in S)) S.roleTalk=null;
  if(!S.seasonStats) S.seasonStats={apps:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0,cupApps:0,cupGoals:0,cupAssists:0,gradeMulAcc:0};
  ['impactAtk','impactOrg','impactDef','keyPasses','tackles','cupApps','cupGoals','cupAssists','gradeMulAcc'].forEach(k=>{ if(typeof S.seasonStats[k]!=='number') S.seasonStats[k]=0; });
  /* 1205.3 方案 A：老存档 history 无 gradeMul → 补 1（旧口径逐比特不变，
     不追溯改写历史评级）。幂等：已有合法值的条目原样保留。 */
  if(Array.isArray(S.history)){
    S.history.forEach(h=>{ if(h&&typeof h.gradeMul!=='number') h.gradeMul=1; });
  }
  if(!S.careerStats) S.careerStats={apps:0,goals:0,assists:0,cleanSheets:0,motm:0,ratings:[],seasons:0};
  if(!Array.isArray(S.careerStats.ratings)) S.careerStats.ratings=[];
  /* 1203.13：休赛期回顾用的逐场累计。老存档没有这两个字段，
     补 0/null 即可 —— 回顾面板对缺失的高光场次会写「没有留下记录」，
     不会报错，也不会伪造一场不存在的比赛。 */
  if(typeof S.seasonCleanSheets!=='number') S.seasonCleanSheets=0;
  if(!('seasonBest' in S)) S.seasonBest=null;

  /* 1205.0b：奖杯分组键回填 + 个人荣誉档案兜底。
     老档的联赛奖杯只有 {year,name}（name 形如 'Premier League冠军'），
     杯赛奖杯有 cup 字段。冠军室要按赛事聚合计数，必须有可靠的分组键：
       · 有 cup → kind:'cup'
       · 否则按 name 反查级别英文名 → kind:'league' + tier
       · 反查不到（更老的中文级别名 / 手改档）→ kind:'other'，
         单独归一组按 name 计数，绝不猜测、绝不丢奖杯。
     幂等：已有 kind 的条目原样保留，反复读档不会改写字段。 */
  if(!Array.isArray(S.trophies)) S.trophies=[];
  S.trophies.forEach(t=>{
    if(!t||typeof t!=='object') return;
    if(t.kind) return;
    if(t.cup && CUP_DEFS[t.cup]){ t.kind='cup'; return; }
    const nm=String(t.name||'');
    const hit=CLUB_TIERS.find(c=>nm===c.name+'冠军');
    if(hit){ t.kind='league'; t.tier=hit.tier; return; }
    /* 更老的中文级别名（3 级世界遗留）：按中文名映射，仍归联赛组 */
    const cn={'英超':1,'英冠':2,'英甲':3,'英乙':4,'全国联赛':5};
    for(const k in cn){
      if(nm===k+'冠军'){ t.kind='league'; t.tier=cn[k]; return; }
    }
    const cupHit=CUP_ORDER.find(id=>nm===CUP_DEFS[id].name+'冠军');
    if(cupHit){ t.kind='cup'; t.cup=cupHit; return; }
    t.kind='other';
  });
  /* 个人荣誉档案：老档没有这个字段。不追溯补发 ——
     过去的赛季没有评选过，凭空发奖等于伪造历史。 */
  if(!Array.isArray(S.awards)) S.awards=[];
  S.awards=S.awards.filter(a=>a&&typeof a==='object'&&AWARD_BY_ID[a.id]);

  /* 移除已废弃字段：伤病 / 士气 / 状态 / 训练强度 */
  ['morale','trainInt','form','injuredWeeks','injuryWeeks','injuryName','injuryLevel','injuryRisk','matchInjury']
    .forEach(k=>{ delete S[k]; });

  /* 训练选择：新版是「方向_性质」 */
  if(typeof S.trainLine!=='string') S.trainLine='tech';
  if(typeof S.trainNature!=='string') S.trainNature='basic';
  /* 1203.5：专精（intense）已移除 —— 旧档选过专精的迁移到专项，
     否则 findTrainModule 返回 null，训练面板会整块失效。 */
  if(S.trainNature==='intense') S.trainNature='focus';
  if(S.trainNature!=='basic'&&S.trainNature!=='focus') S.trainNature='basic';
  if(typeof S.trainDays!=='number') S.trainDays=TRAIN_DAYS_DEFAULT;
  /* 天数收窄到 1~5：旧档的 0 天抬到 1，6 天压到 5 */
  S.trainDays=clamp(Math.round(S.trainDays),TRAIN_DAYS_MIN,TRAIN_DAYS_MAX);
  /* 训练计划里也可能存着 intense / 越界天数，一并迁移 */
  if(S.trainPlan&&typeof S.trainPlan==='object'){
    if(S.trainPlan.nature==='intense') S.trainPlan.nature='focus';
    if(typeof S.trainPlan.days==='number'){
      S.trainPlan.days=clamp(Math.round(S.trainPlan.days),TRAIN_DAYS_MIN,TRAIN_DAYS_MAX);
    }
  }
  /* 训练适应度已移除（1203.5）：字段保留仅为兼容，不参与任何计算 */
  if(!S.trainStreak||typeof S.trainStreak!=='object'){
    S.trainStreak={line:null,n:0};
  }else{
    if(typeof S.trainStreak.line!=='string') S.trainStreak.line=null;
    if(typeof S.trainStreak.n!=='number'||S.trainStreak.n<0) S.trainStreak.n=0;
  }

  if(typeof S.seasonMeanMul!=='number') S.seasonMeanMul=1;
  /* 模拟赛季策略：旧档没有则补空。
     1202.5：reportArchive（月报归档）已随生涯归档功能移除，旧档里的残留一并清掉 */
  S.simPlan=S.simPlan?normalizeSimPlan(S.simPlan):null;
  delete S.reportArchive;
  /* 种子随机流：旧档没有 rngState，用 seed 重建（seed 也缺则给固定值，
     保证旧档读入后同样可复现）。流状态随存档 JSON 自动保存/恢复。 */
  if(typeof S.seed!=='number') S.seed=1;
  S.seed=(S.seed>>>0)||1;
  if(typeof S.rngState!=='number') S.rngState=S.seed;
  S.rngState=S.rngState>>>0;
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

  /* 生涯大事记（1205.4 F1）：老档无 eventsLog → 补空数组；
     非法条目（null / 缺 text / text 非字符串）剔除，合法保留。
     容量封顶与 pushEvent 同口径（EVENTS_LOG_CAP），防老档膨胀。 */
  if(!Array.isArray(S.eventsLog)) S.eventsLog=[];
  S.eventsLog=S.eventsLog.filter(e=>e&&typeof e.text==='string');
  if(S.eventsLog.length>EVENTS_LOG_CAP) S.eventsLog=S.eventsLog.slice(-EVENTS_LOG_CAP);
  /* 1205.16 B2：关键战新闻不追溯补发 —— 老档没有这一季的判定记录，
     凭空补一条等于改历史。这里只做**结构兜底**：keyMatch 条目必须带
     合法 season/round，缺字段的剔除（与 pushEvent 写入语义同口径）。 */
  S.eventsLog=S.eventsLog.filter(e=>e.type!=='keyMatch'
    ||(typeof e.season==='number'&&typeof e.round==='number'));

  /* 1205.8 N5：成熟期突破计数兜底。老档无字段 → 0（不追溯补发：
     过去的赛季没有结算过突破，凭空补计次等于改历史）。
     非法值（负数/非数/超上限）一律钳到 [0, MATURITY_BREAK_MAX]。 */
  S.maturityBreaks=clamp(Math.round(Number(S.maturityBreaks)||0),0,MATURITY_BREAK_MAX);

  /* 1205.11 P3：加练记录兜底。老档无字段 → []（不追溯补发：
     过去没申请过就是没申请过，凭空补一条等于白送一季加成）。
     只保留结构合法的记录；season 必须是正整数。
     **不合并进 demandLog** —— 两个载体职责不同（见 DRILL 常量注释 ④）。 */
  if(!Array.isArray(S.drillLog)) S.drillLog=[];
  S.drillLog=S.drillLog.filter(r=>r&&typeof r.season==='number'&&r.season>=1)
    .map(r=>({season:Math.round(r.season),voice:Number(r.voice)||0,
      chance:Number(r.chance)||0,granted:!!r.granted,
      club:typeof r.club==='string'?r.club:'',win:'summer',
      ...(r.repLoss?{repLoss:DRILL_REFUSE_REP}:{})}));

  /* 定位：旧档的 rotate / fringe（边缘球员）已废弃。
     1202.6：fringe 并入 squad（有用一员），其余非法值按能力重算。 */
  if(S.roleId==='fringe') S.roleId='squad';
  if(ROLE_ORDER.indexOf(S.roleId)<0) S.roleId=coachRecommend(S);
  /* 1202.7：谈判层字段已在上方统一 delete，这里不再补默认值
     （旧版在此处又把 coach / coachCycle 补回来，等于迁移没生效）。 */
  /* 1202.6：租借逻辑整体移除 —— 旧档的租借身份/母队/租借报价全部清掉。
     正在租借中的旧档：就地转为当前球队的永久球员（合同至少保 1 年）。 */
  if(S.onLoan){
    S.onLoan=null;
    S.contractYears=Math.max(1,Math.round(Number(S.contractYears)||1));
  }
  delete S.parentClub;
  if(Array.isArray(S.offers)){
    /* 1204.3：被动报价市场移除 —— 旧档的转会/求购/出售报价一律清掉，
       只保留母队续约与主动示好的回应（租借/归队更早就已废弃）。 */
    S.offers=S.offers.filter(o=>o && (o.kind==='renew'||o.kind==='approach'));
  }
  /* 定位球任务：「不参与」已移除，旧档 none 转主罚手 */
  if(!S.spTask || S.spTask==='none') S.spTask='taker';
  /* 训练安排 / 月报（v1129.2 起） */
  if(!('trainPlan' in S)) S.trainPlan=null;
  if(typeof S.planRound!=='number') S.planRound=-1;
  if(!('month' in S)) S.month=null;
  if(!('seasonLog' in S)) S.seasonLog=null;
  if(!('lastTransferNews' in S)) S.lastTransferNews=null;
  if(!('pendingReport' in S)) S.pendingReport=null;
  if(!S.trainPlan){
    S.trainPlan={line:S.trainLine||'tech',nature:S.trainNature||'basic',
      days:(typeof S.trainDays==='number'?S.trainDays:3),picks:[]};
  }

  /* 联赛对象校验：旧档没有 league，或者还是 8 队旧联赛；换队/降级后
     也可能出现 tier / playerIdx 对不上。只重建「结构不对」的联赛，
     正常存档保留积分榜与已踢轮次。 */
  /* 1203.19：老档补队徽身份键。
     优先从最后一次转会记录反查新东家池位；没有转会史 = 随队升降级，
     身份名就是出身队名，按名字在全池反查（100 队中文名唯一）。
     都查不到才按当前池位锁一个。 */
  if(!S.clubCrestKey){
    S.clubCrestKey=null;
    const hist=Array.isArray(S.transferHistory)?S.transferHistory:[];
    const last=hist.length?hist[hist.length-1]:null;
    if(last&&last.to){
      LEAGUE_TIERS.forEach(t=>t.clubs.forEach((c,i)=>{
        if(c.name===last.to) S.clubCrestKey=t.id+'-'+i;
      }));
    }
    if(!S.clubCrestKey&&S.clubName){
      LEAGUE_TIERS.forEach(t=>t.clubs.forEach((c,i)=>{
        if(c.name===S.clubName) S.clubCrestKey=t.id+'-'+i;
      }));
    }
    if(!S.clubCrestKey) S.clubCrestKey=S.clubTier+'-'+S.clubIdx;
  }
  const L=S.league;
  const badLeague=!L || !Array.isArray(L.teams) || L.teams.length!==20
    || !Array.isArray(L.schedule) || L.schedule.length!==38
    || +L.tier!==S.clubTier || L.playerIdx!==S.clubIdx
    || !L.teams[S.clubIdx];
  if(badLeague){
    S.league=createLeague(S.clubTier,S.clubIdx,null,calcCA(S),false,S.clubName,S.clubCrestKey,S.clubBoost||0,S.squadShift||null,narrativeCfg(S).tierGapMul||1);
    if(S.league.teams[S.clubIdx]){
      S.league.teams[S.clubIdx].name=S.clubName||clubName(S.clubTier,S.clubIdx);
      S.clubName=S.league.teams[S.clubIdx].name;
    }
  }else{
    /* 正常档：队对象补 crestKey（老档没有这个字段）。
       玩家队用身份键，AI 队按当前池位 —— 与 createLeague 同口径。 */
    L.teams.forEach((t,i)=>{
      if(!t.crestKey) t.crestKey=(i===S.clubIdx)?S.clubCrestKey:(L.tier+'-'+i);
    });
    /* 1204.4：补强点数必须真的落在联赛表上，不能只存字段。
       正常档要保留积分榜与已踢轮次，所以不整体重建 —— 只把补强增量
       补进玩家队的**球队份额**（baseAtk/baseDef），再按存档的权重
       重新混合出 atk/def。球员份额 plAtk/plDef 与权重原样不动。
       幂等：用 baseAtkRaw（未含补强的原始基本盘）做锚，反复读档不会叠乘。
       1205.0c：applyClubBoost 统一处理**全部 20 支队**（从 Raw 重算）。
       球队伤病系统已移除，AI 队结果与旧版逐比特一致。 */
    applyClubBoost(S);
  }
  /* 1203 Phase C：杯赛存档迁移。
     旧档没有 cups → 建一份新签表，然后把「已经过去的周」自动补完
     （cupCatchUp），保证读档后周历不卡住、也不会让已踢半季的档
     突然多出十场没打过的杯赛。
     结构校验：签表池必须是数组、roundIdx 合法，否则重建。 */
  if(!Array.isArray(S.cupLog)) S.cupLog=[];
  if(!S.cupHistory||typeof S.cupHistory!=='object') S.cupHistory={};
  if(typeof S.cupDoublePending!=='boolean') S.cupDoublePending=false;
  /* 1203.1：双赛周缓存与恢复标记。读档后必须重算（周次可能已变）。
     旧档的 trainCapWeek/trainCapValue（训练上限缓存）已废弃 ——
     双赛周不再锁训练天数，这两个字段直接丢弃。 */
  S.doubleWeekCache=-1;
  S.doubleWeekValue=false;
  if(typeof S.cupRecoveredRound!=='number') S.cupRecoveredRound=-1;
  delete S.trainCapWeek; delete S.trainCapValue;
  /* 1203.11：揭幕战（社区盾）标记。旧档没有这个字段 —— 按「已踢」处理，
     否则读一个进行到第 20 轮的旧档会突然冒出一场社区盾要补踢。
     只有确实还停在揭幕周（viewRound 0 且社区盾未结算）才置 false。 */
  if(typeof S.shieldDone!=='boolean'){
    const sh=S.cups&&S.cups.shield;
    const vr=(typeof S.viewRound==='number')?S.viewRound:0;
    S.shieldDone=!(sh&&sh.involved&&sh.alive&&sh.roundIdx<=0&&vr===0);
  }
  /* 1203.10：按日体能账本的「本周已入账计划」。
     杯赛结算后 cupLeagueRecovery 要从周四续走到周六，必须知道
     本周原本练了几天、练的哪条线 —— 旧档没有这个字段，置 null，
     续走时退回 G.trainDays / G.trainLine（见 cupLeagueRecovery 的兜底）。
     round 用 -1 表示「不属于任何一周」，避免误认成第 0 轮的计划。 */
  if(!S.weekFitPlan||typeof S.weekFitPlan!=='object') S.weekFitPlan=null;
  else if(typeof S.weekFitPlan.round!=='number') S.weekFitPlan=null;
  /* 1203.9：抽签动画已播周标记（旧档没有 → -1，下次双赛周前会补播）。
     drawnRound 是整轮抽签缓存，结构不对就丢弃（结算时重抽）。 */
  if(typeof S.cupDrawShownWeek!=='number') S.cupDrawShownWeek=-1;
  if(S.cups&&typeof S.cups==='object'){
    CUP_ORDER.forEach(id=>{
      const st=S.cups[id];
      if(!st||typeof st!=='object') return;
      const dr=st.drawnRound;
      if(dr&&(!Array.isArray(dr.pairs)||typeof dr.rIdx!=='number')) st.drawnRound=null;
    });
  }
  /* 1205.19 C1：欧洲冠军杯跨版本补键 —— **必须在 cupsBad 校验之前**。
     老档（1205.18 及更早）的 cups 里没有 euro 键，而下面的校验用
     CUP_ORDER.some，`undefined` 会被判「签表损坏」→ 整份重建，
     把玩家已踢的国内杯进度一并抹掉。先补成合法的 null（= 无资格），
     校验就不会误红；真实资格判定放在校验之后单独做。 */
  if(S.cups&&typeof S.cups==='object'&&!('euro' in S.cups)) S.cups.euro=null;
  const cupsBad=!S.cups||typeof S.cups!=='object'||CUP_ORDER.some(id=>{
    const st=S.cups[id];
    if(st===null) return false;                      /* 无资格 = 合法的 null */
    if(!st||typeof st!=='object') return true;
    if(!Array.isArray(st.pool)||!Array.isArray(st.survivors)) return true;
    if(typeof st.roundIdx!=='number'||st.roundIdx<0) return true;
    if(!Array.isArray(st.log)) return true;
    return false;
  });
  if(cupsBad){
    const savedG=G;
    G=S;
    initCups(S);
    G=savedG;
  }
  /* 1205.19 C1：欧洲冠军杯的跨版本资格兜底。
     ------------------------------------------------------------
     上面已把缺失的 euro 键补成 null（合法的「无资格」），所以老档不会
     触发整份签表重建。这里再按**真实资格**判定一次：
       · stable 档（euroCup:false）→ cupEuroQualified 恒 false，保持 null；
       · drama/brutal 老档且上季英超前 4 → 建签表（不凭空发席位），
         随后由下面的 cupCatchUp 按已踢轮数追平进度。
     euroNewsSeason 兜底为 -1（老档没有这个字段）。
     注意：这里**不补发** euroOn 新闻 —— 跨版本读档不弹「当时」的事
     （与换帅/袖标/约谈同纪律）。 */
  if(typeof S.euroNewsSeason!=='number') S.euroNewsSeason=-1;
  if(S.cups&&typeof S.cups==='object'){
    if(!NARRATIVE[S.narrative].euroCup){
      /* stable 档读回：即使老档手改出了 euro 签表也一律清空（铁律） */
      S.cups.euro=null;
    }else if(!S.cups.euro&&cupEuroQualified(S)){
      const savedG=G;
      G=S;
      S.cups.euro=cupNewState(CUP_DEFS.euro,S);
      G=savedG;
    }
  }
  /* 进度追平：无论签表是新建的还是旧档带的，都要按存档已踢轮数补齐。
     显式传 S.viewRound —— 此刻全局 viewRound 还没恢复。 */
  {
    const savedG=G;
    G=S;
    cupCatchUp(S, typeof S.viewRound==='number'?S.viewRound:0);
    G=savedG;
  }
  /* 1205.12 F3：迁移完成后打上当前格式版本号。
     老档无此字段 → 上面所有字段嗅探兜底照旧跑完（一处未改），
     跑完才 stamp，于是「已迁移到当前格式」这件事有了显式凭据。
     无条件覆盖（含非法值）：迁移的语义就是「产出当前格式」。 */
  S.saveVersion=SAVE_VERSION;
  return S;
}
