/* ============================================================
   足球人生 · 静态配置
   ------------------------------------------------------------
   这里只放“可调数值 / 名称 / 文案 / 概率表 / 成就表”。
   修改平衡性时优先改这个文件，不要动引擎逻辑。
   ============================================================ */
'use strict';

/* ============================================================
   一、属性体系：三条线（v1130.2 重构）
   ------------------------------------------------------------
   三线分工（这是整套数值的地基，改之前先读这里）：
   · 身体 = 能踢多久 + 硬碰硬的成功率
           耐力 → 体能总量（决定出场时长）；速度/力量/弹跳 → 跑动、对抗、争顶类判定
   · 技术 = 所有事件的成功率（含非关键节点）
           抢断 → 干净下脚、封堵、拦截（防守技术）；盘带 → 一对一突破
           定位球不再作为属性：主罚质量 = 射门 + 技术 + 冷静（见 SETPIECE_TASK）
           头球 → 争顶攻门与门前包抄（与弹跳配合）
   · 精神 = 关键事件的比例（越强越容易在高光时刻被球找到）+ 关键事件的成败
           盯人 → 防守站位与跟人，决定被对手单吃的概率
   ============================================================ */
/* 五个位置：中轴线 + 边路 */
const POSITIONS=['前锋','边锋','中场','后卫','边后卫'];
const POS_SHORT={前锋:'ST',边锋:'WF',中场:'MF',后卫:'CB',边后卫:'WB'};
/* 兼容旧档：老位置名 → 新位置名 */
const POS_MIGRATE={'中锋':'前锋','中后卫':'后卫'};
/* 位置 → 模板：边锋与前锋共用一套、边后卫与后卫共用一套 */
const POS_TEMPLATE={前锋:'前锋', 边锋:'前锋', 中场:'中场', 后卫:'后卫', 边后卫:'后卫'};

/* 三套位置模板：前锋（含边锋）/ 中场 / 后卫（含边后卫）
   同模板位置共享属性表，差异只由角色权重与事件偏置体现
   · 精神线：决断 + 镇定（原冷静改名）全位置共有；
     前锋模板 = 无球跑动 + 才华；中场模板 = 工作投入 + 团队合作；
     后卫模板 = 盯人 + 防守站位 + 侵略性 */
const ATTRS_BY_POS={
  前锋  :['finishing','heading','technique','passing','offball','flair','decisions','composure','pace','strength','jumping','stamina'],
  边锋  :['finishing','dribbling','technique','passing','decisions','composure','workrate','teamwork','pace','strength','jumping','stamina'],
  中场  :['passing','technique','dribbling','tackling','vision','workrate','teamwork','decisions','pace','strength','jumping','stamina'],
  后卫  :['tackling','heading','marking','passing','positioning','aggression','decisions','composure','pace','strength','jumping','stamina'],
  边后卫:['tackling','marking','passing','technique','positioning','workrate','decisions','composure','pace','strength','jumping','stamina'],
};
/* 全属性并集（仅作兜底遍历用，具体逻辑一律以 ATTRS_BY_POS 为准） */
const ATTRS=Array.from(new Set([].concat.apply([],Object.values(ATTRS_BY_POS))));

const ATTR_LABEL={
  pace:'速度', stamina:'耐力', strength:'力量', jumping:'弹跳',
  finishing:'射门', heading:'头球', passing:'传球', technique:'技术',
  dribbling:'盘带', tackling:'抢断',
  vision:'视野', decisions:'决断', composure:'镇定', offball:'无球跑动',
  flair:'才华', workrate:'工作投入', teamwork:'团队合作',
  marking:'盯人', positioning:'防守站位', aggression:'侵略性'
};

/* 属性 → 三条线（训练方向、成长与判定都靠这张表） */
const ATTR_DOMAIN={
  pace:'body', stamina:'body', strength:'body', jumping:'body',
  finishing:'tech', heading:'tech', passing:'tech', technique:'tech', dribbling:'tech', tackling:'tech', marking:'tech',
  vision:'mind', decisions:'mind', composure:'mind', offball:'mind',
  flair:'mind', workrate:'mind', teamwork:'mind',
  positioning:'mind', aggression:'mind'
};

/* 属性面板分组：按模板分列三线（顺序固定：技术 / 精神 / 身体） */
const ATTR_GROUPS_BY_POS={
  前锋:[
    {name:'技术', line:'tech', keys:['finishing','heading','technique','passing']},
    {name:'精神', line:'mind', keys:['decisions','composure','offball','flair']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
  边锋:[
    {name:'技术', line:'tech', keys:['finishing','dribbling','technique','passing']},
    {name:'精神', line:'mind', keys:['decisions','composure','workrate','teamwork']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
  中场:[
    {name:'技术', line:'tech', keys:['passing','technique','dribbling','tackling']},
    {name:'精神', line:'mind', keys:['decisions','vision','workrate','teamwork']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
  后卫:[
    {name:'技术', line:'tech', keys:['tackling','heading','marking','passing']},
    {name:'精神', line:'mind', keys:['decisions','composure','positioning','aggression']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
  边后卫:[
    {name:'技术', line:'tech', keys:['tackling','marking','passing','technique']},
    {name:'精神', line:'mind', keys:['decisions','composure','positioning','workrate']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
};

/* ---------- 场上角色（位置内细分，开档选定、固定不变） ----------
   角色只改两件事：CA 权重分布 + 比赛事件池的抽中偏置。
   不锁事件、不锁行为：抢点中锋也能传球，只是传球权重低、CA 占比小。 */
const ROLES_BY_POS={
  前锋:[
    {id:'poacher',  name:'突前前锋', tag:'终结',
     desc:'顶在最前的猎手：<b>射门、速度</b>是吃饭本事，第一时间出现在球该到的地方，进球是唯一使命。'},
    {id:'target',   name:'拖后中锋', tag:'做球',
     desc:'回撤接应的进攻轴：<b>力量、传球</b>扛住中卫背身做球，自己抢点得分，也给插上的队友喂饼——进球助攻两开花。'}
  ],
  边锋:[
    {id:'insidef',  name:'内锋', tag:'爆点',
     desc:'逆足边锋：<b>盘带、速度</b>撕开边路，内切打门，从边线杀进禁区完成最后一击。'},
    {id:'winger',   name:'边锋', tag:'组织',
     desc:'边路进攻发起点：<b>传球、技术</b>在肋部拿球做文章，下底起球、内收直塞，助攻是主要产出，见缝插针自己来一脚。'}
  ],
  中场:[
    {id:'AM',       name:'组织核心', tag:'大脑',
     desc:'球队节拍器：<b>传球、视野</b>掌控节奏，进攻从他脚下发起，助攻是主要产出。'},
    {id:'box2box',  name:'全能中场', tag:'B2B',
     desc:'禁区到禁区：<b>工作投入、耐力</b>两头跑，攻防两端都有你的身影。'},
    {id:'DM',       name:'后腰', tag:'屏障',
     desc:'中场屏障：<b>抢断、力量</b>断球扫荡，把危险掐死在萌芽里。'}
  ],
  后卫:[
    {id:'stopper',  name:'上抢后卫', tag:'绞杀',
     desc:'防线上的獒犬：<b>抢断、力量</b>主动上压逼抢，在对方拿球转身前下脚。'},
    {id:'ballplaying',name:'拖后后卫', tag:'兜底',
     desc:'防线最后一道闸：<b>防守站位、镇定</b>沉在防线身后兜底，靠站位和判断化解单刀。'}
  ],
  边后卫:[
    {id:'wingback', name:'边翼卫', tag:'套边',
     desc:'边路走廊：<b>速度、传球</b>套上套下，传中落点是主要输出，防守靠队友补位。'},
    {id:'fullback', name:'边后卫', tag:'稳妥',
     desc:'防守优先：<b>盯人、镇定</b>先守好后脚，进攻见缝插针，永远不丢自己的位置。'}
  ]
};
/* 任意位置兜底「全能」：老档迁移用（新开档不提供全能） */
const FALLBACK_ROLE={
  前锋:{id:'balanced', name:'全能', tag:'—'}, 边锋:{id:'balanced', name:'全能', tag:'—'},
  中场:{id:'balanced', name:'全能', tag:'—'}, 后卫:{id:'balanced', name:'全能', tag:'—'},
  边后卫:{id:'balanced', name:'全能', tag:'—'}
};

/* ---------- CA 权重：按「位置 × 角色」查表 ----------
   CA 是「虚量」：全 20 才 300，实际天花板远低于此（见 CA_CEIL）。
   BASE_WEIGHTS = 位置基准；ROLE_WEIGHT_ADJ = 角色偏置
   （+0.05 / −0.03 两档，改完自动归一化，保证每行合计 1.0）。 */
/* 属性设计原则（v1130.2）：
   · 技术 technique = 技术类事件核心：关键传球/射门/定位球/过人判定都吃它
   · 决断 decisions = 进攻向精神：能否把握机会、抓住进攻时机
   · 镇定 composure = 防守向精神：对进攻球员的合理限制、防守动作的质量
   · 力量 strength + 头球 heading = 定位球抢点；力量单独 = 对抗事件
   · 速度 pace = 过人、跑位；工作投入 workrate = 跑位/防守（关键事件多时低投入者隐身）
   · 团队合作 teamwork = 非关键配合的成功率，也是关键传球/跑位的辅助 */
const BASE_WEIGHTS={
  /* 前锋模板（含边锋） */
  前锋  :{finishing:.18,heading:.09,technique:.13,passing:.10,offball:.13,flair:.09,decisions:.13,composure:.10,pace:.14,strength:.08,jumping:.07,stamina:.06},
  边锋  :{finishing:.14,dribbling:.17,technique:.15,passing:.13,decisions:.12,composure:.09,workrate:.11,teamwork:.10,pace:.16,strength:.06,jumping:.05,stamina:.10},
  /* 中场模板 */
  中场  :{passing:.20,technique:.16,dribbling:.10,tackling:.12,vision:.14,workrate:.14,teamwork:.12,decisions:.15,pace:.09,strength:.08,jumping:.07,stamina:.13},
  /* 后卫模板（含边后卫） */
  后卫  :{tackling:.16,heading:.11,marking:.14,passing:.11,positioning:.14,aggression:.11,decisions:.13,composure:.13,pace:.09,strength:.16,jumping:.11,stamina:.11},
  边后卫:{tackling:.13,marking:.13,passing:.14,technique:.11,positioning:.12,workrate:.11,decisions:.12,composure:.11,pace:.15,strength:.09,jumping:.08,stamina:.13}
};
/* 角色偏置：+0.05 = 关键属性（加），−0.03 = 用不上的（减）
   1203.17 角色体系重构（13→11）：伪九号并入拖后中锋、边前腰并入边锋。
   1203.18 描述-权重对齐：每个角色描述只写 2 个关键属性，且必须正好是
   keyAttrsOf 权重前二（确认页绿色高亮）—— 文案与高亮同一口径。
   关键前二：突前=射门/速度；拖后=力量/传球；内锋=盘带/速度；边锋=传球/技术；
   前腰=传球/视野；全能=工作投入/耐力；后腰=抢断/力量；
   上抢=抢断/力量；拖后后卫=站位/镇定；边翼卫=速度/传球；边后卫=盯人/镇定 */
const ROLE_WEIGHT_ADJ={
  /* 前锋 */
  poacher:{finishing:+.05,pace:+.05,decisions:+.04,heading:-.04,composure:-.02,offball:+.03,strength:-.03,jumping:-.03},
  /* 拖后中锋 = 旧支点型 + 伪九号融合：对抗轴（力量）+ 做球轴（传球）顶前二，
     头球/技术/决断/才华留作优势档，射门不再削 —— 球助双修 */
  target:{strength:+.10,passing:+.07,heading:+.04,technique:+.02,decisions:+.02,flair:+.02,jumping:+.02,finishing:-.04,offball:-.04,pace:-.05,stamina:-.03},
  /* 边锋 */
  insidef:{dribbling:+.06,pace:+.05,finishing:+.05,technique:+.03,passing:-.03,workrate:-.03,teamwork:-.04},
  /* 边锋 = 旧下底边锋 + 边前腰融合：组织轴（传球/技术）顶前二，
     速度/盘带留作优势档（边路爆点手段），射门微削 —— 主助次球 */
  winger:{passing:+.10,technique:+.07,pace:+.03,dribbling:+.02,decisions:+.03,teamwork:+.03,workrate:+.01,finishing:-.03,composure:-.03,strength:-.02},
  /* 中场：越靠前越偏策应（组织核心=纯策应，后腰=纯防守） */
  AM:{passing:+.06,vision:+.09,technique:+.03,decisions:+.04,teamwork:+.03,dribbling:-.02,tackling:-.06,strength:-.04,jumping:-.03,stamina:-.02},
  /* 全能中场：跑动轴（工作投入/耐力）顶前二，传球/团队合作/力量留优势档 */
  box2box:{workrate:+.10,stamina:+.08,teamwork:+.04,passing:-.02,strength:+.05,tackling:+.03,technique:-.03,vision:-.03},
  /* 后腰：绞杀轴（抢断/力量）顶前二 —— 力量 +.08 压过传球，屏障定位 */
  DM:{tackling:+.09,strength:+.12,workrate:+.03,decisions:+.01,vision:-.05,technique:-.04,dribbling:-.04,jumping:-.03,passing:-.04},
  /* 边后卫：边翼卫速度/传球顶前二（工作投入退优势档）；
     边后卫盯人/镇定顶前二（速度退优势档，稳妥不靠冲） */
  wingback:{pace:+.07,passing:+.06,workrate:+.05,tackling:+.02,decisions:+.01,positioning:-.05,strength:-.04,jumping:-.03},
  fullback:{marking:+.07,composure:+.07,pace:+.02,tackling:-.02,decisions:-.03,aggression:-.03,passing:-.02},
  stopper:{strength:+.05,tackling:+.06,aggression:+.05,heading:+.03,marking:-.03,composure:-.02},
  ballplaying:{positioning:+.07,composure:+.06,passing:+.04,decisions:+.03,aggression:-.05,tackling:-.02,heading:-.03}
};
/* 位置 × 角色 → CA 权重表（归一化后合计 1.0） */
function roleWeights(pos, roleId){
  const base=BASE_WEIGHTS[pos]||BASE_WEIGHTS['中场'];
  const adj=ROLE_WEIGHT_ADJ[roleId]||{};
  const w={};
  let sum=0;
  for(const k in base){ w[k]=base[k]+(adj[k]||0); sum+=w[k]; }
  for(const k in w) w[k]=w[k]/sum;
  return w;
}

/* ---------- 定位球任务（开档可选，替代原「定位球属性」） ----------
   1203.9：职责二分，要么想进球，要么想助攻 ——
   · taker 主罚手：角球/任意球都归你主罚，但你不起脚打门，
     专司把球送到最危险的地方，吃 传球+技术+决断（技术与精神）
   · target 得分手：有人主罚时你冲禁区抢点，吃 弹跳+头球+力量（身体素质）
   1202.6：「不参与」选项已移除 —— 定位球时间站外场毫无存在感，
   每个球员都必须在这两种任务里选一个。 */
const SETPIECE_TASKS=[
  {id:'taker',  name:'主罚手', tag:'助攻',
   desc:'角球、任意球<b>都归你主罚</b>，但你不起脚打门——你专司把球送到队友的头上、脚下。质量看<b>传球、技术、决断</b>：落点刁不刁、时机对不对，全在这一脚里。<b>想刷助攻，选这个。</b>'},
  {id:'target', name:'得分手', tag:'进球',
   desc:'定位球开进禁区时<b>你去抢点</b>——前点甩头、后点包抄、混战里先碰到球。质量看<b>弹跳、头球、力量</b>，纯粹的身体素质比拼。<b>想进球，选这个。</b>'}
];

/* ---------- 旧属性重定向（存档迁移用） ----------
   setpiece（定位球）不再存在：老档数值按比例并入 technique；
   其余旧键一对一映射到新键。 */
const ATTR_MIGRATE={
  setpiece:'technique',
  crossing:'passing', dribbling:'dribbling', marking:'marking', heading:'heading'
};

/* 每个位置的核心属性（高龄衰减优先保护，也是「强化训练」的默认目标） */
const POS_CORE_ATTR={前锋:'finishing',边锋:'dribbling',中场:'passing',后卫:'tackling',边后卫:'tackling'};

/* ---------- 联赛（五级 × 20 队，CA 虚量 300 标尺） ----------
   CA = Σ(attr/20 × 权重) × 300 → 全 10 = 150，全 13 = 195，全 16 = 240。
   各级均值/标准差见下方 LEAGUE_QUALITY（与 leagues.js 的 LEAGUE_TIERS 一致）。
   星级换算见引擎 caPercentile。 */
/* 联赛与球队来自 js/leagues.js（五级 × 20 队，CA 驱动） */
const CLUB_TIERS=LEAGUE_TIERS.map(t=>({
  name:t.name, tier:t.id,
  clubs:t.clubs.map(c=>c.name)
}));

const LEAGUE_QUALITY={
  1:{name:'Premier League', mean:205, sd:16, lo:120, hi:300},
  2:{name:'Championship',   mean:180, sd:14, lo:100, hi:270},
  3:{name:'League One',     mean:155, sd:12, lo:85,  hi:240},
  4:{name:'League Two',     mean:132, sd:10, lo:70,  hi:220},
  5:{name:'National League',mean:112, sd:8,  lo:55,  hi:200}
};

/* 球员实际能达到的 CA 天花板：全 16 = 240。
   全 20（300）永远达不到 —— 这就是「虚量」的意义：
   属性练到头也做不到三条线全满，只能在「均衡」和「有特点」之间选。 */
/* 球员实际能达到的 CA 天花板：全 20 = 300。
   v1134：285 → 300（放开到「单项可满 20」，见 paAttrCap）。
   旧版封顶 19 级（285），导致属性练到 19 就再也推不动：
   玩家在 27~28 岁冲到 5★ 之后，剩下的赛季完全没有成长空间，
   「巅峰期」变成了「停滞期」。现在允许单属性练满 20，
   让顶级球员有一条「把长板磨到极致」的路，虽然极难（经验曲线尾部极陡）。 */
const CA_CEIL=300;

/* 属性相对联赛均值的画像系数（跑动类略高、防守技术略低） */
const ATTR_NORM={
  finishing:0.96, heading:0.92, passing:1.0, technique:1.0, dribbling:0.95, tackling:0.95,
  pace:1.05, stamina:1.05, strength:1.0, jumping:1.0,
  vision:0.98, decisions:1.0, composure:1.0, offball:0.98,
  flair:0.92, workrate:1.02, teamwork:1.0,
  marking:0.95, positioning:0.98, aggression:0.96
};

const FIRST_NAMES=['小','阿','李','王','张','刘','陈','杨','赵','黄','周','吴','徐','孙','马','朱','林','郭','何','高'];
const GIVEN_NAMES=['磊','强','军','伟','勇','杰','峰','涛','斌','超','辉','鹏','宇','晨','阳','风','龙','翔','轩','泽','俊','凯','浩','子墨','天翼','明轩','博文','思远','志豪','嘉禾'];

/* ============================================================
   1205.1 P3 · 教练实体（coachSystem，仅 drama/brutal）
   ------------------------------------------------------------
   1202.7 之后「教练」一直只是个文案角色：定位升降弹一句「主教练谈话」，
   但说话的人没有名字、没有风格、没有任期，换不换帅对玩家毫无影响。
   P3 把他做成实体：
     · 名字 —— 从下面两个池子里掷一次，跟着存档走（不是每次现抽）；
     · 风格 —— 决定他偏爱哪条线，适配你的打法时个人产出小幅上浮，
       不匹配时小幅下压（±6% 量级，见 engine.COACH_STYLE_FIT）；
     · 任期 —— 成绩长期低于集团预期就下课，换帅时定位重评一次。

   风格三条线（与训练三线同口径，玩家一眼能对上）：
     press  高位压迫 —— 吃身体与跑动，前锋/边锋受益
     counter 防守反击 —— 吃决断与速度，防守球员与快马受益
     possess 控球渗透 —— 吃技术与传球，中场组织者受益
   每条风格给一组位置倍率，中性 1.00，幅度控制在 ±6%：
   教练是「更懂用你 / 不太会用你」，不是「废掉你」。 */
const COACH_SURNAMES=['徐','韩','曹','彭','曾','肖','田','董','袁','潘','蒋','蔡','余','杜','叶','程','魏','苏','吕','丁','沈','任','姚','卢','姜','崔','钟','谭','陆','汪'];
const COACH_GIVEN=['建国','卫东','振华','长河','明远','守成','立山','怀安','正业','铁林','伯庸','敬之','汉章','慕辰','守恒','延年','宗霖','望舒','秉文','若谷'];
const COACH_STYLES=[
  {id:'press',   name:'高位压迫', line:'body',
   desc:'全队压上抢第二落点，跑动量拉满。身体好、肯回追的球员在他手下最吃香。',
   fit:{前锋:1.06, 边锋:1.05, 中场:0.98, 边后卫:1.03, 后卫:0.96}},
  {id:'counter', name:'防守反击', line:'mind',
   desc:'退防扎紧、转换要快。决断好、启动快的球员受益，慢节奏组织者会被牺牲。',
   fit:{前锋:1.05, 边锋:1.06, 中场:0.96, 边后卫:1.02, 后卫:1.05}},
  {id:'possess', name:'控球渗透', line:'tech',
   desc:'球权攥在脚下，一层层往里渗透。技术与传球好的球员是核心，纯冲击型会被边缘化。',
   fit:{前锋:0.97, 边锋:0.99, 中场:1.06, 边后卫:1.02, 后卫:1.00}}
];
const COACH_STYLE_BY_ID={};
COACH_STYLES.forEach(s=>{ COACH_STYLE_BY_ID[s.id]=s; });

/* ---------- 出身选择（1203.9 重排：起点级别从低到高） ----------
   1202.6 身份重做：右侧说明只写「所在级别 + 球员定位」的身份描写，
   不再讲窗口/租借等机制。租借逻辑已整体移除，豪门弃子不再带母队。
   1203.9 改名：天才少年→天才少年（tier5）/ 豪门弃子→豪门弃子（tier3）/
   临门一脚保留（tier2）。id 不动，存档与测试引用全部兼容。
   1204.8b：临门一脚→中流砥柱（id 仍 hometown，存档 duty 字段兼容）；
   起始定位分化 —— 天才 CA92~96 只有本级 2★，配不上常规先发，改「有用一员」
   替补起步（连续 3 场 ≥7.0 自动升档）；中流砥柱是即战核心，直接「核心球员」。 */
const ORIGIN_OPTIONS=[
  {id:'genius', name:'天才少年', tag:'潜力', tier:5,
   desc:'17 岁，英格兰全国联赛（第 5 级别）球队的<b>有用一员</b>。天赋出众的少年，从替补席起步——机会要自己抢，所有人都说他属于更大的舞台。'},
  {id:'youth', name:'豪门弃子', tag:'重新证明', tier:3,
   desc:'20 岁，英格兰足球甲级联赛（第 3 级别）球队的<b>常规先发</b>。曾被豪门青训放弃，如今在低级别联赛重新证明自己——憋着一口气要让老东家后悔。'},
  {id:'hometown', name:'中流砥柱', tag:'即战核心', tier:2,
   desc:'24 岁，英格兰足球冠军联赛（第 2 级别）中游球队的<b>核心球员</b>。射术已成，球队围绕他建队的成熟得分手，来了就要扛起进球责任。'}
];

/* ---------- 角色创建：个人特点（让某条线起点更高） ---------- */
const TRAIT_OPTIONS=[
  {id:'tech', name:'技术优秀', tag:'稳定', line:'tech',
   desc:'技术线起点最高：<b>传球射门更准</b>，事件成功率提升最直接。'},
  {id:'body', name:'身体天赋高', tag:'耐跑', line:'body',
   desc:'身体线起点最高：<b>耐力足、能踢满</b>，对抗与争顶也占优。'},
  {id:'mind', name:'精神属性强', tag:'关键', line:'mind',
   desc:'精神线起点最高：<b>关键球更容易找到你</b>，高光与失误都更多。'}
];

/* ---------- 经验曲线（界面不显示经验数字） ----------
   v1134 重写：从「绝对等级指数」改为「进度锚定」。

   旧实现 need = base × 1.30^(lv-1)，其中 base 各属性差 40%（射门 20 / 耐力 14），
   而开档属性起点差 3 倍（射门 12 / 才华 4）。两件事叠在一起出大问题：
     · 才华 4 级 → 5 级只要 20 经验（base 15 × 1.30^3 × 0.62）
     · 射门 12 级 → 13 级要 376 经验（base 20 × 1.30^11 × 0.62）
   相差 19 倍 —— 于是「精神线」单季能涨 27 CA，「技术线」只能涨 12 CA。
   实测 13 个角色里，效率离散度最高到 13 倍；更荒谬的是
   「技术优秀」特质（技术线起点更高）反而练得更慢，成了负收益陷阱。

   新实现只问一件事：**你离上限还有多远**。
     need = XP_LV_BASE × (1 + 进度^XP_CURVE_P × XP_CURVE_AMP)
   进度 = (当前等级-1)/(上限-1)，所有属性同一起跑线。
   于是曲线形状统一、成长快慢只由「训练方向 × 角色线权重」决定，
   这正好是设计意图：练什么线、什么属性，玩家自己说了算。 */
const XP_LV_BASE=30;      /* 统一基数：任何属性「第一级」的成本 */
const XP_CURVE_AMP=14;    /* 进度爬到上限时的额外倍数 */
const XP_CURVE_P=2.2;     /* 前段平缓、后段陡：低等级好练，逼近上限极难 */
/* 属性「学习难度」微调：只保留 ±10% 的个性差异（技术型属性略难、体能型略易），
   不能再像旧版那样差 40% —— 那会让「练射门」天然比「练耐力」贵一半，
   和玩家选的训练方向打架。 */
const ATTR_XP_BASE={
  finishing:1.10, heading:1.00, technique:1.05, dribbling:1.02, passing:1.02, tackling:1.00,
  pace:0.95, stamina:0.92, strength:0.98, jumping:0.98,
  vision:1.00, decisions:1.03, composure:1.05, offball:0.98,
  flair:1.00, workrate:0.96, teamwork:0.94,
  marking:0.98, positioning:1.00, aggression:0.96
};

/* ============================================================
   二、训练：发展方向 × 练习性质（九宫格）
   ------------------------------------------------------------
   方向：身体 / 技术 / 精神（只练该线的属性 → 天然无法三线兼顾）
   性质：
   · 基础：该线全部属性均摊，消耗低、收益平
   · 专项：该线权重最高的 2 项重点，收益 ×1.3
   · 强化：该线权重最高的 1 项极限，收益 ×1.65、消耗最高；
           24 岁后开启「重分配」（从同线低权重属性抽 1 点补到重点上）
   cost = 单个训练日的体能消耗（占体能总量的百分比）
   ============================================================ */
const TRAIN_LINES=[
  {id:'body', name:'身体', desc:'速度 / 耐力 / 力量 / 弹跳'},
  {id:'tech', name:'技术', desc:'射门 / 头球 / 盘带 / 传球 / 抢断 / 盯人'},
  {id:'mind', name:'精神', desc:'视野 / 决断 / 镇定 / 无球跑动 / 才华 / 工作投入 / 团队合作'}
];
/* plus = 面板上显示的「+」个数（越高越集中）
   xp = 每轮每项属性的经验倍率。总经验 = xp × picks。
   ------------------------------------------------------------
   1203.5 训练重做（玩家反馈，取代 1203 的三性质表）：
   ① 去掉「专精」。只练 1 项在实战里是鸡肋 —— 撞潜力墙后经验大半溢出，
      手机端还要多点一层选择，收益却和专项差不多。删繁就简。
   ② 均衡与专项**体能消耗拉平**（cost 都是 3）。
      旧表 1 / 4 / 9 的价差让「均衡」变成无脑最优（最便宜还总量最高），
      性质选择形同虚设。现在两者一样累，区别只在**收益分布**：
        均衡 = 4 项均分（每项 0.85）—— 打基础、补短板
        专项 = 2 项高权重（每项 1.70）—— 磨尖刀、练绝活
      总经验完全相等（3.4），所以这是纯粹的「宽 vs 尖」取舍，
      不存在哪个更划算，只有哪个更适合你现在的需要。
   ③ 去掉「训练适应度」衰减。连续练同线不再打折 ——
      衰减会让模拟赛季和补短板都变得难受（想补的短板越补越慢），
      而「三线轮转」本来就该由角色权重和潜力墙自然引导，不需要额外惩罚。
   ④ 训练天数 0~6 改为 1~5，掐掉两端极端：
      0 天（整周不练）和 6 天（练满不休息）都不是真实球队的安排。 */
const TRAIN_NATURES=[
  {id:'basic', name:'均衡', cost:3, xp:0.85, picks:4, plus:1},
  {id:'focus', name:'专项', cost:3, xp:1.70, picks:2, plus:2}
];
/* U22 均衡加成：青年期打基础（全线均摊）额外效率 */
const TRAIN_YOUTH_BASIC_MUL=1.15;
const TRAIN_YOUTH_BASIC_AGE=22;
/* 经验溢出率：某一项练到潜力上限后，这份训练量有多少比例转投别的属性。
   · 0    = 不溢出（练满就彻底浪费）
   · 1    = 全额溢出（练满等于没损失，潜力墙形同虚设）
   取中间值：专注有代价，但不会被惩罚。 */
const TRAIN_OVERFLOW_RATE=0.30;
/* 1203.5：两种性质都能小幅突破潜力上限（幅度相同）。
   旧版只有专精能突破，专精一删这条就没了 —— 于是「练出绝活」的爽感消失。
   现在均衡/专项一视同仁：潜力墙是软约束，练得够久总能磨过去一点。 */
const TRAIN_BREAKTHROUGH=true;
/* 27~30 平台期的重分配概率（挪点不造点）：专项更集中，挪得更狠。 */
const RESPEC_P_BASIC=0.25;
const RESPEC_P_FOCUS=0.50;
/* 训练模块 id 形如 body_basic；由「方向 × 性质」实时拼装 */
function findTrainModule(lineId,natureId){
  const line=TRAIN_LINES.find(l=>l.id===lineId);
  const nature=TRAIN_NATURES.find(n=>n.id===natureId);
  if(!line||!nature) return null;
  return {id:line.id+'_'+nature.id, line:line.id, lineName:line.name,
    nature:nature.id, natureName:nature.name, name:line.name+nature.name,
    cost:nature.cost, xp:nature.xp, picks:nature.picks, plus:nature.plus};
}

/* ---------- 周期训练（天数制 1~5） ----------
   一周 = 6 天（一周一赛）：训练 d 天 + 休息 (6-d) 天。
   收益「递增」：练得越多，单日收益越高（DAY_XP_GAIN），
   但体能消耗也在递增（第 d 天额外消耗 FIT_TRAIN_DAY_EXTRA × d），
   所以长训练必须靠好耐力与后面的休息周来支撑。
   1203.5：可选天数收窄到 1~5（TRAIN_DAYS_MIN/MAX）。
   0 天（整周不练）与 6 天（练满不休息）都是极端安排，真实球队不会这么干，
   掐掉两端后体能账更好算，手机端滑条也不会误触到「白练一周」。
   WEEK_DAYS 仍是「一周可训练日预算 = 6」，用于休息日与体能恢复计算。 */
const WEEK_DAYS=6;
const TRAIN_DAYS_MIN=1;
const TRAIN_DAYS_MAX=5;
const TRAIN_DAYS_DEFAULT=3;
/* v1131：单日训练经验基准从 5 降到 3 —— 旧值下单季 CA 能涨 24，
   三个赛季就到英冠/英超水平，而球队每两年才升一级，能力与联赛脱节
   导致数据爆炸（英乙 42 球）。降到 3 后单季约 +13 CA，
   让「熬出头」的过程回到 6~8 个赛季。 */
const TRAIN_DAY_XP=3;                        /* 单日训练经验基准系数 */
/* 第 n 天的收益倍率（递增）。索引 0 占位不用（天数从 1 起）。
   1203.5：去掉 0 天与 6 天两端，倍率表按 1~5 天重新标定，
   3 天（默认）的累计收益与旧表 3 天基本持平，保证生涯曲线不被推快。 */
const DAY_XP_GAIN=[1,1.25,1.5,1.8,2.15,2.55];
const FOCUS_BOOST=1.8;                          /* 重点属性额外权重 */
const TRAIN_COST_MUL=1;                         /* 训练消耗全局倍率 */
/* 练「本角色用不上的那条线」时的效率下限。
   0.72 = 弱线每季成长约为强势线的七成：值得练（补短板），但不划算（不是最优解）。
   没有这个系数，三线就只是 CA 权重不同、练起来一样快，
   玩家感受不到「我是技术型还是身体型」。 */
const TRAIN_WEAK_LINE_EFF=0.72;
/* 比赛的「三线权重」：同样 CA 下，谁能在场上拿到更多镜头。
   这不是 CA 权重（CA 是能力结构），而是「这个位置在比赛里靠什么吃饭」：
   · body 高的球员踢得更久 → 关键点更多（这才是身体线的真实价值）
   · tech 高的球员处理球成功率更高（见 eventSuccessProb）
   · mind 高的球员更容易拿到关键处理机会（见 bigChance） */
/* ---------- 体能（总量制） ----------
   · 容量 = FIT_CAP_PER_STAMINA × 耐力（耐力 10 → 100 点）
   · 满场消耗 = 联赛固定点数（与耐力无关）：英超 65 / 英冠 50 / 英甲~全国联赛 35
   · 恢复按「容量的百分比」：休息日 11%/天，训练日基础 9%/天，
     再扣掉当日训练消耗（模块 cost% + 第 d 天额外 1.2%×d）
   · 3 练 3 休（默认）：9×3 − 1.2×6 + 11×3 = 52.8% ≈ 一场消耗 → 刚好回满
   体能只决定「还能踢多久」，不再影响发挥（发挥只由属性决定）。 */
const FIT_CAP_PER_STAMINA=10;
const FIT_MATCH_COST_PT={1:65, 2:50, 3:35, 4:35, 5:35}; /* 英超/英冠/英甲/英乙/全国联赛 满场消耗点数 */
/* ---------- 位置化比赛消耗（1203 体能管理） ----------
   满场消耗 = 联赛基准 × 位置/角色系数。现实跑动距离：
   边翼卫/全能中场 11~12km > 边锋/前锋 10~11km > 中卫 9~9.5km。
   旧版全位置一个消耗值，CB 和 WB 一样累 —— 位置差异不存在。
   现在 WB/B2B 一周双赛必须轮换，CB 可以连轴转：
   「控制真正影响比赛位置的出场时间」的数值基础。 */
const POS_FIT_COST={前锋:1.00, 边锋:1.08, 中场:1.00, 边后卫:0.95, 后卫:0.72};
const ROLE_FIT_COST={
  wingback:1.18, box2box:1.15, fullback:0.95,
  /* 1203.4：后腰是防守型中场 —— 覆盖面积大但高强度冲刺少，
     消耗应低于进攻型中场/前锋（真实跑动数据：DM 冲刺距离约为 ST 的 60%） */
  DM:0.92, AM:0.95,
  stopper:0.75, ballplaying:0.70
};
/* ---------- 疲劳影响发挥（1203） ----------
   旧版体能只决定「踢多久」，不影响发挥 —— 耐力收益单一。
   现在开场体能低于 60% 后，事件成功率线性下滑（60%→20% 降到 ×0.88）：
   高耐力 = 踢得久 + 全场状态稳定；低体能硬撑 = 关键时刻掉链子。
   注意用的是「开场体能百分比」（fitBefore），不是场上实时值 ——
   否则所有人下半场都被惩罚，等于变相全局降成功率。 */
const FIT_FRESH_PCT=60;      /* 高于此值无疲劳惩罚 */
const FIT_TIRED_PCT=20;      /* 低于此值惩罚封顶 */
const FIT_FATIGUE_MIN=0.88;  /* 最大疲劳惩罚（成功率 ×0.88） */
const FIT_RECOVER_REST=11;                      /* 休息日恢复（容量%） */
const FIT_RECOVER_TRAIN=9;                      /* 训练日基础恢复（容量%） */
const FIT_TRAIN_DAY_EXTRA=1.2;                  /* 第 d 个训练日的额外消耗（容量% × d） */
const FIT_LOW_SUB_PCT=40;                       /* 常规先发：体能跌破此值（=「疲惫」档）即被换下 */
const FIT_KEY_SUB_PCT=20;                       /* 核心球员：跌破此值（=「需要休息」档）才被换下 */
/* 体能换人的最早分钟。体能模型下半场只剩约 49%，正好卡在门槛上，
   不加这个栅栏的话先发球员会在 46~48 分钟（下半场第一个关键点）就被换下，
   下半场一个镜头都播不出来。真实比赛因体能换人普遍在 60 分钟后。 */
const FIT_SUB_EARLIEST=60;

/* ============================================================
   杯赛系统（1203 Phase C）
   ------------------------------------------------------------
   三项国内杯赛，完全现实化的参赛资格：
     · 足总杯 FA Cup     —— 全 5 级（第 5 级先打资格赛）
     · 联赛杯 League Cup —— 仅 1~4 级（全国联赛没有联赛杯）
     · 社区盾 Community Shield —— 仅英超，揭幕战（联赛冠军 vs 足总杯冠军）

   设计要点：
     · 单场淘汰，平局 → 加时 30 分钟 → 点球大战（不设重赛，保证周历可排）
     · 杯赛插在联赛周中 → 形成「一周双赛」，该周训练天数上限 6 → 3
     · 玩家手动决定每场杯赛的出场方式：出场 / 轮换（替补）/ 轮休（不登场）
       —— 体能管理的核心决策点：WB/B2B 连轴转必须轮换，CB 可以连踢
     · AI 半区用泊松模型模拟（与 league.js 同一套 leagueMatchLambda）
     · 淘汰赛内核是通用结构（pool + rounds + ties），未来欧战挂同一接口

   ---- 签表数学（必须自洽，否则轮次会抽空） ----
   每级 20 队。足总杯可用 100 队，联赛杯 80 队。
   每轮 field = 该轮参赛队数，winners = ceil(field/2)（奇数队有轮空，现实足总杯同样有轮空）。
   足总杯：资格赛 20(第5级) → 10；第一轮 50(10+20第4级+20第3级) → 25；
           第二轮 25 → 13；第三轮 53(13+20英超+20英冠) → 27；
           第四轮 27 → 14；第五轮 14 → 7；1/4决赛 7 → 4；半决赛 4 → 2；决赛 2 → 1。
           合计 20+20+20+20+20 = 100 队，恰好全部用完。
   联赛杯：第一轮 40(第3+4级) → 20；第二轮 40(20+20英冠) → 20；
           第三轮 40(20+20英超) → 20；第四轮 20 → 10；第五轮 10 → 5；
           1/4决赛 5 → 3；半决赛 3 → 2；决赛 2 → 1。合计 80 队。
   轮次名由「倒数第几轮」决定（决赛/半决赛/1/4决赛），其余按序号叫第N轮 ——
   这样无论奇偶轮空都能正确命名，不需要 field 恰好是 2 的幂。

   entryTier：该级别球队从哪一轮开始参赛（索引指向 rounds，-1 表示不参赛）。
   英超/英冠踢足总杯第三轮才进场（现实如此），英甲/英乙第一轮，全国联赛资格赛。
   ============================================================ */
const CUP_DEFS={
  fa:{
    id:'fa', name:'足总杯', short:'足总杯', en:'FA Cup',
    tiers:[1,2,3,4,5],
    /* rounds 按「全体赛事」的轮次列出；week = 该轮所在的联赛轮（1-based） */
    rounds:[
      {key:'qual', name:'资格赛',       week:2,  field:20, from:[5]},
      {key:'r1',   name:'第一轮',       week:4,  field:50, from:[3,4]},
      {key:'r2',   name:'第二轮',       week:8,  field:25, from:[]},
      {key:'r3',   name:'第三轮',       week:13, field:53, from:[1,2]},
      {key:'r4',   name:'第四轮',       week:18, field:27, from:[]},
      {key:'r5',   name:'第五轮',       week:23, field:14, from:[]},
      {key:'qf',   name:'四分之一决赛', week:28, field:7,  from:[]},
      {key:'sf',   name:'半决赛',       week:33, field:4,  from:[]},
      {key:'f',    name:'决赛',         week:37, field:2,  from:[]}
    ],
    /* 各级别从哪一轮进场（rounds 索引） */
    entry:{1:3, 2:3, 3:1, 4:1, 5:0},
    repWin:6, repFinal:2,
    /* 早期轮次更容易抽到低级别对手（足总杯的「巨人杀手」土壤） */
    drawBias:'early'
  },
  lc:{
    id:'lc', name:'联赛杯', short:'联赛杯', en:'League Cup',
    tiers:[1,2,3,4],
    rounds:[
      {key:'r1', name:'第一轮',       week:3,  field:40, from:[3,4]},
      {key:'r2', name:'第二轮',       week:7,  field:40, from:[2]},
      {key:'r3', name:'第三轮',       week:12, field:40, from:[1]},
      {key:'r4', name:'第四轮',       week:17, field:20, from:[]},
      {key:'r5', name:'第五轮',       week:22, field:10, from:[]},
      {key:'qf', name:'四分之一决赛', week:26, field:5,  from:[]},
      {key:'sf', name:'半决赛',       week:31, field:3,  from:[]},
      {key:'f',  name:'决赛',         week:35, field:2,  from:[]}
    ],
    entry:{1:2, 2:1, 3:0, 4:0},
    repWin:4, repFinal:1,
    drawBias:'early'
  },
  shield:{
    id:'shield', name:'社区盾', short:'社区盾', en:'Community Shield',
    tiers:[1],
    /* 1203.11：社区盾是新赛季揭幕战，在联赛第一场**之前**踢。
       玩家原话：「社区盾杯有一个问题，这个是在联赛第一场之前发生的，
       对应调整一下逻辑」。
       week:0 = 揭幕周（联赛第 1 周之前那一周），不是联赛第 1 周。
       现实里社区盾就是英超开赛前一周末的独立赛事，不与任何联赛轮同周，
       所以它**不构成双赛周** —— 那一周只有这一场比赛。
       引擎用 cupRoundsAtWeek(0) 命中它，isDoubleWeek 从 week>=1 起算，
       天然把揭幕周排除在双赛周之外（见 cups.js）。 */
    rounds:[{key:'f', name:'决赛', week:0, field:2, from:[1]}],
    entry:{1:0},
    repWin:2, repFinal:0,
    /* 社区盾是表演赛性质：平局直接点球，不加时（现实规则） */
    noExtraTime:true,
    /* 参赛资格另行判定：上季联赛冠军 vs 上季足总杯冠军（见 cupShieldTeams） */
    invitational:true
  }
};
const CUP_ORDER=['shield','lc','fa'];   /* 展示顺序 */
/* ---------- 1203.1 周日历模型 ----------
   真实世界的双赛周：周中杯赛（周三）+ 周末联赛（周六），
   中间隔 2~3 天恢复，而不是「杯赛终场哨响立刻踢联赛」。
   一周 7 天：周一~周日；WEEK_DAYS=6 仍是可训练日预算（周一~周六），
   周日固定休息。杯赛日/联赛日不安排训练。 */
const WEEK_DAY_LABELS=['周一','周二','周三','周四','周五','周六','周日'];
const CUP_MATCH_DAY=2;                 /* 周三（0-based） */
const LEAGUE_MATCH_DAY=5;              /* 周六（0-based） */
/* 1203.11 揭幕周（社区盾）：联赛第 1 轮之前那一周，week 编号 0。
   它只有一场比赛（周六的社区盾），没有联赛，所以不是双赛周 ——
   训练照常最多 5 天，日历上周六是「杯赛日」而不是联赛日。
   SHIELD_WEEK 用于杯赛周次匹配，SHIELD_MATCH_DAY 是它在日历上的位置。 */
const SHIELD_WEEK=0;
const SHIELD_MATCH_DAY=5;              /* 揭幕战排在周六（与联赛日同位） */
/* 1203.9：双赛周训练上限自动缩到 3 天（周一/周二/周四），
   恢复日固定排在杯赛之后（周五）。不再用 ×1.6 消耗惩罚 ——
   取舍由「可练天数」直接体现，体能账不再暗中加倍。
   常量保留为 1（weekTrainCostMul 恒等 1），旧引用兼容。 */
const CUP_WEEK_TRAIN_COST_MUL=1;
const CUP_WEEK_TRAIN_CAP=3;            /* 双赛周训练天数上限 */
/* 关键战判定阈值：第 30 轮起，涉及争冠区（前 4）/保级区（后 4）/
   升级区（前 3）/降级区（后 3）的对阵算关键战（见 engine.keyMatchOf） */
const KEY_MATCH_WEEK=30;
/* 杯赛出场方式（1203.9：出场由教练按球员定位决定，与联赛同一套规则，
   不再让玩家手选。三个 id 保留 —— 日志/战绩/旧档仍引用；
   手动流程里只会用到 play（按定位出战），rotate/rest 仅内部兜底。 */
const CUP_APPEARANCE={
  play:  {id:'play',   name:'出场', desc:'按当前定位正常出战'},
  rotate:{id:'rotate', name:'轮换', desc:'替补登场只踢下半场，省一半体能'},
  rest:  {id:'rest',   name:'轮休', desc:'本场不登场，完整休息'}
};
/* 轮换模式的出场计划：45 分钟替补登场，踢到终场（不因体能/评分提前换下）。
   fromExact：精确在 45' 登场，不走「45' 后前 3 个关键点随机挑一个」——
   否则可能挑到 68'，实际只踢 22 分钟，与面板承诺的「踢下半场」不符。 */
const CUP_ROTATE_PLAN={name:'轮换出场', roleId:'rotate', start:false, from:45, fromExact:true, subAt:0, subByFit:0, subByRating:0};
/* 加时赛：30 分钟，额外体能消耗按满场的 1/3 计，额外 1~2 个关键点 */
const CUP_ET_MINUTES=30;
const CUP_ET_COST_RATIO=1/3;
/* 点球大战：双方各 5 轮，之后突然死亡 */
const CUP_PEN_ROUNDS=5;

/* ---------- 比赛通用成长 ----------
   v1132 重新设计：训练与比赛走两条独立的成长线。
     · 训练：吃年龄系数（越老越练不动）——「年轻时靠训练涨得快」
     · 比赛：完全不吃年龄系数，收益只由「联赛级别 × 评分 × 出场时间」决定
   这样 24 岁之后的人不会因为年龄而彻底停止成长：只要还在踢高水平比赛，
   他就还在变强；反过来，待在低级别联赛踢再多年也突破不了上限。
   这正是「英冠吃力 → 必须爬到英超 → 26~28 岁在英超达到 5★」的数值基础。
   旧的 matchGrowth 里有一句 `if(ageFactor(age)<=0) return []`，
   27 岁以后比赛成长直接被清零，球员最强的时候恰好停止进步。 */
/* 1203.22 巅峰数据上调：BASE 1.05 → 2.2。
   玩家反馈「巅峰期来得太晚、到英超就掉星」：旧值下 seed 20261203 的生涯
   29 岁才摸到英超 4.5★（CA221），31 岁掉回 4★ 只有 9 球 —— 最强的年纪
   恰好不在最强的联赛，「球王巅峰」根本没机会出现。
   比赛成长是爬坡期的主引擎（训练吃年龄衰减，27+ 基本停涨），
   把 BASE 提到 2.2 后实测：26~28 岁到达英超 5★（CA250+），
   28~31 岁平台期稳定输出 20~30 球 —— 与本节开头「26~28 岁在英超达到 5★」
   的设计目标重新对齐。不取 2.6（实验 G2）：那会让部分生涯 25 岁就 5★、
   峰值冲到 41 球，突破 balance-audit 的 5★≤40 球护栏。
   级别倍率不动：低级别（×1.0~1.5）加速有限，「想变强必须往上爬」保持。 */
const MATCH_GROWTH_BASE=2.2;
/* 联赛级别 → 比赛成长倍率（核心：级别越高收益越大）。
   英超一场的学习量 ≈ 全国联赛的 4.4 倍。
   配合「低级别一场只有 1.0」，玩家想继续变强就必须往上爬 ——
   在英乙踢到 30 岁也摸不到英超 5★，而在英超踢 3 个赛季就能补回来。
   总量（BASE=2.2，1203.22）是按「26~28 岁到达 5★」倒推校准的：
   BASE 2.6 时部分生涯 25 岁就摸到英超 5★ 且峰值 41 球，太快；
   BASE 1.05（旧值）把爬坡期拉长到 12+ 个赛季，29 岁才到英超，巅峰错位。 */
const MATCH_GROWTH_BY_TIER={1:4.4, 2:3.1, 3:2.2, 4:1.5, 5:1.0};
const MATCH_RATING_BASE=6.0;

/* ---------- 教练沟通：赛季分三个周期 ---------- */
/* 每个半场的关键点数量：默认 5 个（全场 10 个）。
   级别之间不再有数量差——戏剧密度统一，节奏靠战术选择调整。
   v1132：8 → 5。原来全场 16 个关键点，一场下来进球/助攻/失误都太多，
   实测赛季进球虚高到 32~40 个。压缩到全场 10 个之后，
   「单季 25 球」才真正对应「联赛顶级射手」，而不是人人都是。 */
const KEY_NODES_BY_TIER={1:5, 2:5, 3:5, 4:5, 5:5};
/* 战术对下半场关键点数量的调整（绝对值）：
   加快节奏 7 个 / 保持现状 5 个 / 保持耐心 3 个（上半场固定 5 个）。
   注意：这个数字是「实际会播出来的数量」，不是「在 47~89 分钟里撒几个」——
   engine 会根据剩余体能把撒点窗口压到「你还在场上的那段时间」，
   否则提前下场会让后半段的点全部作废，选加快节奏反而镜头更少。 */
const TAC_NODES={normal:5, tempo:7, cautious:3};
/* 战术对关键处理成功率的倍率 —— 1203.5 语义重做（玩家反馈）。
   ------------------------------------------------------------
   旧语义：加快节奏 = 镜头+ 但「我自己」成功率−、体能−−。
   代价叠了两层（成功率降 + 体能降），收益只有镜头，玩家算下来是亏的。
   新语义（用户口径）：**用体能换节奏**，成功率是**双方共享**的：
     · 加快节奏：阵线前压、攻防转换变快 → 双方机会都变多、都更容易打成
       （互捅）。我方镜头+、双方成功率+，代价只有体能−−。
     · 保持耐心：回收阵线、拖慢回合 → 双方机会都变少、都更难打成。
       我方镜头−、双方成功率−，回报是体能++（省下来踢下一场）。
   于是三个选项各有清晰的一句话：
     加快节奏 = 拿体能赌进球（双方都涨，比分容易变大）
     保持现状 = 什么都不换
     保持耐心 = 拿节奏换体能（双方都降，比分容易变小）
   成功率同时作用于对手期望进球（见 engine.js 的 oppXG × TAC_SUCC），
   这样「互捅」是真的互捅，不是只有我方受益。 */
const TAC_SUCC_RATE={normal:1, tempo:1.10, cautious:0.90};
/* 战术对下半场体能消耗的倍率 —— 体能是这次交换的唯一筹码。
   1203.5：1.12/0.86 → 1.22/0.74，把「体能换节奏」的价差拉开，
   让双赛周的取舍真的有分量（加快节奏踢完这场，下一场就吃力）。 */
const TAC_COST_RATE={normal:1, tempo:1.22, cautious:0.74};

/* ---------- 背景进球 / 背景射门（队友与对手，不经过你的关键点）----------
   v1201.2：从「一句比分播报」改成「两步式」——

   旧实现的队友/对手进球只播一句话 + 一个比分片，玩家感受是「哦，比分变了」。
   而玩家自己的进球是「铺垫（等待结果…）→ 彩框揭晓」，这套两段式才是
   比赛转播的节奏。既然同一个球场上发生的事，表现力不该差这么多。

   所以这里按「铺垫 / 结果」成对写：narrative 只写情境不写结果，
   goal 写结果。界面拿 narrative 先演一段，再揭晓 goal。

   另外补了「未成功」的一档（MISS_*）：真实的比赛里，一次进攻大概率是
   被扑出、打偏、被挡出。只有把所有进攻都写成进球，比分牌才会变成
   「哦，又变了」。加上射失之后，「起脚 → 屏息 → 没进」这个落差
   才能把后面的进球衬出来。

   写文案的三条约束（和关键事件文案一致）：
     · narrative 不剧透结果（不能写「射门得分」当铺垫）
     · goal / miss 各自只说一件事，不复述铺垫
     · 不写具体人名，队友就叫「队友」，对手就叫「对手」 */
/* v1201.13：重写 BG_EVENTS（背景进攻文案池）
   ------------------------------------------------------------
   旧池子的两个毛病：
   ① 长度是被「一行装得下」逼出来的 —— '球进了。'、'远射尝试'、
      '球被门将没收。' 这类残句占了近三分之一。版式放宽到两行之后，
      它们没有理由再短。
   ② narrative 与 goal 的接力不成立。好例子：
        narrative '队友反越位成功，单刀杀入禁区'
        goal      '面对门将，他选了挑射——球进了！'
      铺垫把「怎么形成的单刀」讲完了，结果却只报了一句「球进了」，
      等于后一段比前一段更空。
   现在每条都按「铺垫给情境、结果给动作」重新分工：
     narrative 只交代位置、人数、球怎么来的
     goal/miss 只交代最后那一下踢成了什么样（脚法、门将反应、球的门柱）
   三条老约束照守：不剧透 / 各说一件事 / 不写具体人名。 */
const BG_EVENTS={
  /* 我方（side 0）进球 */
  teamGoal:[
    {narrative:'队友在禁区弧顶接球，抬脚之前先瞥了一眼球门',goal:'这一脚抽在皮球外侧，绕过门将指尖钻进死角。'},
    {narrative:'边路传中吊向远点，禁区里两个人同时起跳',goal:'队友抢在防守球员之前顶到球，皮球砸进网窝。'},
    {narrative:'中场断球，一瞬间形成了二打一',goal:'一脚横敲带走门将，跟上的队友推射空门得手。'},
    {narrative:'角球开到门前，禁区里挤成一团',goal:'乱军之中队友伸脚一捅，皮球滚过门线。'},
    {narrative:'队友在三十米外突然起脚远射',goal:'门将扑到了球，但力量太大，还是滚了进去。'},
    {narrative:'一连串短传把防线拉散，球送到了禁区右侧',goal:'队友推射远角，皮球贴着立柱内侧进网。'},
    {narrative:'队友反越位成功，独自杀入禁区',goal:'面对出击的门将一脚挑射，皮球越过他落进门。'},
    {narrative:'左路连续两个假动作晃开防守，队友带到了底线',goal:'倒三角回敲到点球点，跟上的队友推射破门。'},
    {narrative:'后卫一脚长传直接找到前场，队友卡住身位',goal:'转身就是一脚抽射，皮球从门将腋下钻了进去。'},
    {narrative:'替补登场的前锋第一次触球就在禁区里',goal:'没有任何调整，直接一脚把球捅进球门。'},
    {narrative:'对方后场出球失误，队友在弧顶截下皮球',goal:'顺势一脚低射，皮球穿过人缝滚进网窝。'},
    {narrative:'队友在禁区里背身拿球，突然一个脚后跟磕传',goal:'插上的队友迎球怒射，皮球直挂上角。'},
    {narrative:'界外球掷进禁区，第一点被顶得又高又远',goal:'队友在弧顶迎着落点凌空抽射，球应声入网。'},
    {narrative:'对方门将开球失误，皮球直接落到队友脚下',goal:'面对大半个空门，队友稳稳把球推进去。'}
  ],
  /* 我方（side 0）射门未果 */
  teamMiss:[
    {narrative:'队友在禁区外找到空当，起脚就打',miss:'皮球擦着立柱外侧偏出，就差那么几厘米。'},
    {narrative:'边路传中吊到后点，队友已经起跳',miss:'头球顶高了，皮球越过横梁，一直飞向看台。'},
    {narrative:'一次漂亮的直塞打穿了防线，队友单刀',miss:'门将果断弃门出击，伸腿把球挡出了禁区。'},
    {narrative:'队友在禁区里连续晃动，终于闪出角度',miss:'这脚射门被后卫用身体挡出，皮球弹回禁区外。'},
    {narrative:'角球开向门前，两队球员挤在门线上',miss:'混战里门将扑到球上，把皮球死死压在门线。'},
    {narrative:'队友在弧顶迎着来球就是一脚凌空',miss:'皮球砸在横梁上弹回场内，你抱头不敢相信。'},
    {narrative:'快速反击，前场三打二，队友在中路带球',miss:'最后一传重了半拍，皮球滚到门将脚下。'},
    {narrative:'队友在二十五米外尝试远射',miss:'门将没有脱手，把球稳稳收进怀里，随即开球。'},
    {narrative:'队友从底线附近强行内切，闪开一人',miss:'这一脚打在补防球员的小腿上，皮球弹出底线。'},
    {narrative:'一脚斜长传找到后点，队友头球摆渡回中路',miss:'跟上的队友一脚推射，皮球高出横梁。'},
    {narrative:'队友晃过出击的门将，面前已是空门',miss:'角度太小，皮球打在边网上，看台一片叹息。'},
    {narrative:'禁区混战，皮球在人群里蹦了两下',miss:'队友抢先捅射，被门线上的人用腿挡了出来。'},
    {narrative:'队友在点球点附近迎球怒射',miss:'门将下意识抬手，皮球被托了一下砸中横梁。'},
    {narrative:'一次流畅的团队配合，最后一传恰到好处',miss:'队友的射门却打在立柱上，弹回了场内。'}
  ],
  /* 对手（side 1）进球 */
  oppGoal:[
    {narrative:'对手在中场做出一脚直塞，穿透了防线',goal:'前锋单刀推射，皮球从门将腋下钻了进去。'},
    {narrative:'对手在禁区外围来回倒脚，寻找空隙',goal:'突然一脚远射，皮球贴着草皮窜进死角。'},
    {narrative:'角球开出，禁区里一片混乱',goal:'对手在后点包抄，一记头球把球顶进网窝。'},
    {narrative:'对手边路强行突破到底线',goal:'倒三角回敲，中路跟上的人一脚推射得分。'},
    {narrative:'一次快速反击，对手前锋甩开了防守',goal:'面对门将一脚低射，皮球从门柱边滚进网窝。'},
    {narrative:'对手把球吊进禁区，门将犹豫了一下',goal:'门将出击没碰到球，对手顶进空门。'},
    {narrative:'对手连续两脚传递就打到了禁区前沿',goal:'一脚抽射打在立柱内侧，皮球弹进球门。'},
    {narrative:'门前一片混乱，谁也没能第一时间解围',goal:'对手抢先一步伸脚，把球从人堆里捅进了球门。'},
    {narrative:'对手在我方半场抢断，立刻把球分到边路',goal:'边路一路带到禁区角，一脚兜射送进远角。'},
    {narrative:'对手的中卫压到中场，一脚过顶球吊向身后',goal:'对方前锋反越位成功，挑射越过门将落入球门。'},
    {narrative:'对方前场逼抢奏效，后卫的出球被直接截下',goal:'就地一脚捅射，门将连反应的时间都没有。'},
    {narrative:'对手在弧顶获得任意球，人墙排得仓促',goal:'皮球从人墙缝隙里钻过去，贴着立柱进网。'},
    {narrative:'对方边锋一个变向就甩开了防守',goal:'下底传中，中路包抄的人把球垫进了球门。'},
    {narrative:'对手耐心倒了几十脚，突然一脚斜插身后',goal:'前锋顺势一抹，小角度把球送进远角。'}
  ],
  /* 对手（side 1）射门未果 */
  oppMiss:[
    {narrative:'对手在禁区外突然起脚',miss:'皮球高出横梁，一直飞进了看台第二排。'},
    {narrative:'对手边路传中，禁区内有人包抄',miss:'头球顶偏了方向，皮球划着弧线滚出底线。'},
    {narrative:'对手前锋反越位成功，形成单刀',miss:'门将果断弃门出击，把球封了出来！'},
    {narrative:'对手在禁区里连续摆脱，闪出射门角度',miss:'最后一脚射门被后卫奋力挡出底线。'},
    {narrative:'对手的角球开向小禁区',miss:'门将高高跃起，双手把球摘了下来。'},
    {narrative:'对手在弧顶处凌空抽射',miss:'皮球狠狠砸在横梁上，弹回场内，前锋抱头。'},
    {narrative:'对手打出一脚穿透力极强的直塞',miss:'接球的人慢了半步，边裁举旗示意越位。'},
    {narrative:'对手在二十五米外尝试远射',miss:'门将没有脱手，把球稳稳抱在怀里，进攻结束。'},
    {narrative:'对手在禁区左侧强行内切，后卫被晃了一下',miss:'这脚射门打在人墙上，皮球弹出了边线。'},
    {narrative:'对手抢到第二落点，直接一脚抽射',miss:'皮球擦着立柱偏出，进攻球员抱头站在原地。'},
    {narrative:'对方前锋挤开中卫，迎球就是一记头槌',miss:'门将站在原地没动，皮球正好砸进他怀里。'},
    {narrative:'对手打出快速反击，禁区前沿形成多打少',miss:'最后一脚传大了，皮球直接滚出底线。'},
    {narrative:'对方边锋内切后拔脚怒射',miss:'皮球被补防的后卫用身体挡出，角球。'},
    {narrative:'对手在混战中觅得空隙，近距离捅射',miss:'门将在门线上把球压住，逃过一劫。'}
  ],
  /* 你已被换下时的进球（此时你是旁观者，视角要退到场边） */
  teamGoalOff:[
    {narrative:'你已经在场边，球队继续压上',goal:'队友在前场再下一城，替补席一片欢腾。'},
    {narrative:'你在场边看着球队打出一次反击',goal:'替补登场的人补射破门，你起身鼓掌。'},
    {narrative:'换人之后球队的攻势反而更猛',goal:'又一次传中，队友头球把比分改写。'},
    {narrative:'你裹着外套站在场边，球队获得角球',goal:'皮球开进禁区，队友抢点把球顶进网窝。'},
    {narrative:'终场前球队还在向前压',goal:'替补前锋抓住机会锁定胜局，教练挥了挥拳。'}
  ],
  oppGoalOff:[
    {narrative:'你已经离场，只能在场边看着',goal:'对手抓住机会攻入一球，教练在场边皱眉。'},
    {narrative:'换人之后防线明显松了',goal:'对手扳回一城，你在替补席上一言不发。'},
    {narrative:'对手把攻势推到了禁区前沿',goal:'一脚射门穿过人堆，皮球窜进网窝。'},
    {narrative:'你在场边热身，眼睛却离不开场内',goal:'对手一次反击得手，替补席安静了下来。'},
    {narrative:'球队少一人应战，防线越收越深',goal:'对手还是找到了缝隙，把球送进了球门。'}
  ],
  /* 1205.2：你**还没登场**时的进球（视角在替补席，不是「离场后」）。
     ------------------------------------------------------------
     旧实现只有 offPitch=subbed 一种「不在场」，于是替补球员在
     45~68 分钟坐在板凳上，看到的却是「你回追不及 / 你抢点破门」这类
     在场视角的文案 —— 与「第 66 分钟才上场」的说明直接矛盾。
     这里补一套替补席视角：外套还没脱、随时准备被叫到名字。
     池长度与 teamGoal/oppGoal 无关也安全：pick() 恒消耗一次 rnd()。 */
  teamGoalBench:[
    {narrative:'你还坐在替补席上，球队已经压过了半场',goal:'队友一脚低射破门，你跟着板凳一起跳了起来。'},
    {narrative:'热身还没做完，场上就传来一阵欢呼',goal:'队友抢点把球送进网窝，助教回头看了你一眼。'},
    {narrative:'你盯着场内，球队的反击打得很快',goal:'三传两递之后队友推射空门，比分被改写。'},
    {narrative:'外套还搭在腿上，角球已经开了出来',goal:'禁区里队友顶到第一点，皮球砸进网窝。'},
    {narrative:'你在场边看着队友把防线越推越高',goal:'一次二过一之后队友抽射远角，替补席炸开了。'}
  ],
  oppGoalBench:[
    {narrative:'你还没被叫到名字，对手已经打到禁区前沿',goal:'一脚射门穿过人堆，你在替补席上攥紧了拳头。'},
    {narrative:'板凳上的你看着球队被压了回来',goal:'对手抓住机会攻入一球，教练在场边喊了两句。'},
    {narrative:'你裹着外套，眼看对手打出一次快速反击',goal:'球进了，替补席一片安静，有人低声骂了一句。'},
    {narrative:'热身区里的你停下了动作',goal:'对手在混战中把球捅进网窝，比分落后了。'},
    {narrative:'你还没上场，防线就先松了一处',goal:'对手补射得手，助教拍了拍你的肩，示意再等等。'}
  ],
  /* 1205.2：还没登场时的射门未果（同样是替补席视角） */
  teamMissBench:[
    {narrative:'你在替补席上看着队友杀进禁区',miss:'这一脚被门将挡出，你跟着叹了口气。'},
    {narrative:'还没轮到你上场，球队已经打出一次好机会',miss:'皮球擦着立柱偏出，板凳上一片惋惜。'},
    {narrative:'你盯着场内，队友在弧顶起脚',miss:'皮球砸在横梁上弹回场内，机会没了。'},
    {narrative:'外套还没脱，队友已经形成单刀',miss:'门将出击把球封了出来，你摇了摇头。'},
    {narrative:'你在场边看队友抢到了第二落点',miss:'射门被后卫用身体挡出，角球。'}
  ],
  oppMissBench:[
    {narrative:'你还没上场，对手已经在禁区外起脚',miss:'皮球高出横梁，你在替补席上松了口气。'},
    {narrative:'板凳上的你看着对手形成单刀',miss:'门将果断出击把球封出，逃过一劫。'},
    {narrative:'你裹着外套，眼看对手抢到落点',miss:'这脚射门打在立柱上弹回场内，好险。'},
    {narrative:'热身还没做完，对手的传中就吊了进来',miss:'头球顶偏，皮球滚出底线。'},
    {narrative:'你在场边盯着对手的一次快速反击',miss:'最后一传重了半拍，球直接滚出底线。'}
  ]
};
/* 背景射门未果的条数（相对背景进球）。真实比赛里一次进攻失败的次数
   远多于成功，但游戏节奏不能被无效进攻灌满 —— 定在 2 倍：
   一场 1.5 个背景进球时，大约再插 3 次「起脚没进」。 */
const BG_MISS_RATIO=2;

/* ---------- 三档定位与出场规则（1202.7：纯表现驱动） ----------
   周期教练谈判已移除：定位由场上表现自动升降（engine.checkRoleChange），
   连续 3 场 ≥7.0 升一档 / 连续 5 场 <6.0 降一档，变动后 3 轮冷却。
   全部确定性执行，不再掷骰：首发就首发，替补就固定时间上场。
   最低档是「有用一员」—— 职业球员不该整季坐穿板凳，
   表现再差也有下半场替补登场的机会（旧 fringe 档已删）。 */
const ROLE_PLAN={
  /* from   = 替补登场的分钟（首发为 0）
     subAt  = 计划下场基准分钟（0 = 只要没触发换人条件就打满）
     常规先发的 subAt 只作开关：实际换人分钟由 appearancePlan 在 65~80 随机 */
  key:    {name:'核心球员', brief:'每场首发，体能见底才下场',
           start:true,  subByFit:FIT_KEY_SUB_PCT, subByRating:0, from:0,  subAt:0},
  starter:{name:'常规先发', brief:'每场首发，踢到下半场后段按计划换下',
           start:true,  subByFit:FIT_LOW_SUB_PCT, subByRating:3, from:0,  subAt:75},
  squad:  {name:'有用一员', brief:'下半场第一个关键节点替补登场',
           start:false, subByFit:0,               subByRating:2, from:45, subAt:0}
};
const ROLE_ORDER=['squad','starter','key'];

/* ---------- 球队档位（band）口径：全站唯一来源 ----------
   band 的判定在 league.js leagueBandOf（直读运行时集团），
   这里只放「文案」与「定位门槛修正」，engine/ui 一律引用，不再各自复制。 */
const BAND_LABEL={title:'争冠', upper:'中上游', safe:'中游', releg:'保级'};
/* 定位门槛修正：争冠队抬门槛、保级队降门槛（coachRecommend 与兴趣值能力匹配共用） */
const BAND_ROLE_REQ={title:0.5, upper:0.25, safe:0, releg:-0.30};

/* ---------- 赛季评级满额表：全站唯一来源 ----------
   ui.js seasonGrade（成绩单 D~S 分级）与 engine.js isSGradeSeason（S 级判定）
   共用此表。impact = 该位置顶级球员一季的合理三维贡献合计。
   1203 攻防平衡 + 三次校准：满额按校准后的真实产出重新定价 ——
   顶级前锋 ≈54（25 球+射正+策应）、顶级中卫 ≈71（35 抢断+11 零封+争顶），
   防守与进攻的满额各自对齐自己的顶级赛季，S 级对两条路都可达。 */
const GRADE_TARGET={
  前锋: {impact:50, tip:'球+助+射正',        detail:{goals:15, assists:6}},
  边锋: {impact:42, tip:'球+助+关键传球',    detail:{goals:10, assists:10}},
  中场: {impact:52, tip:'助+关键传球+对抗',  detail:{goals:6,  assists:10}},
  边后卫:{impact:66, tip:'零封+关键防守+传中', detail:{goals:2,  assists:5}},
  后卫: {impact:70, tip:'零封+关键防守+定位球', detail:{goals:4,  assists:1}}
};
/* 1203.16：中场满额按角色细分。旧版三角色共用 52 ——
   DM 靠零封贡献（+1.6/场）轻松顶满，box2box 三条产出路都漏，
   同一个满额对 DM 是地板、对 box2box 是天花板。
   实测 4.5★ 英超 12 seed：AM 41 / box2box 60 / DM 57，
   满额对齐各自顶级赛季（5★）的合理产出：
     AM 52（组织核心，助攻+关键传球为主）
     box2box 62（两头跑+零封，攻防都算产出，5★ 实测 66.7）
     DM 58（扫荡+零封，防守贡献堆得高，5★ 实测 63.4）
   老存档 summary 没有 role 字段 → 回退位置满额，口径不变。 */
const GRADE_TARGET_ROLE={
  AM:{impact:52}, box2box:{impact:62}, DM:{impact:58}
};
/* 评级查表：角色优先，位置兜底（全站唯一入口，ui/engine 共用） */
function gradeTargetOf(s){
  const byRole=s&&s.role&&GRADE_TARGET_ROLE[s.role];
  return byRole||GRADE_TARGET[(s&&s.position)||'中场']||GRADE_TARGET['中场'];
}

/* ============================================================
   三、比赛关键事件（五位置版）
   ------------------------------------------------------------
   每个节点先掷「是否关键处理」（精神线决定比例），再抽具体事件。
   need 只引用该位置属性表内的键；line 标记该事件主要吃哪条线：
   · tech 技术：射门/头球/传球/盘带/抢断 —— 稳定产出
   · body 身体：冲刺/对抗/争顶 —— 硬碰硬
   · mind 精神：关键处理/盯人 —— 高光或高罚
   定位球事件由 SETPIECE_TASK 动态注入（主罚手/得分手各有专属池）。
   ============================================================ */
const MATCH_EVENTS={
  前锋:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你回撤到中场线上，背对球门伸手向队友要球', need:{passing:.4,technique:.6}},
        {line:'tech', txt:'你把球护在脚下，用后背顶住对手，等队友压上来', need:{technique:.45,strength:.3,composure:.25}},
        {line:'mind', txt:'你主动向持球队友靠近，想做一个二过一', need:{offball:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你在中圈附近背身接球，一脚回做给插上的队友', need:{passing:.45,technique:.35,composure:.2}}
      ],
      dribble:[
        {line:'tech', txt:'你背身拿球，用身体扛住贴防的后卫', need:{strength:.5,technique:.3,composure:.2}},
        {line:'tech', txt:'你从中路带球向禁区压过去，防线上的人开始往中间收', need:{technique:.5,pace:.3,decisions:.2}},
        {line:'body', txt:'你在肋部接球转身，面前只剩一名中卫', need:{pace:.45,technique:.35,strength:.2}}
      ],
      offball:[
        {line:'body', txt:'你看准后卫身后的空当，突然提速朝前点插上去', need:{pace:.5,offball:.3,jumping:.2}},
        {line:'mind', txt:'你在越位线上反复试探，等队友出球', need:{offball:.5,decisions:.3,flair:.2}},
        {line:'body', txt:'你和对方中卫在禁区里争抢位置', need:{strength:.4,jumping:.35,offball:.25}},
        {line:'mind', txt:'你先往前压了两步，再折身向后点迂回，想把盯防的人甩掉', need:{offball:.5,pace:.3,flair:.2}},
        {line:'mind', txt:'角球开出前，你在小禁区边缘和盯防的人互相拉扯', need:{offball:.45,strength:.3,decisions:.25}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'队友把球做给你，你在禁区弧顶调整脚步', need:{finishing:.55,technique:.25,decisions:.2}},
        {line:'mind', kind:'open', txt:'队友一脚直塞打身后，你压着越位线反身插了上去', need:{finishing:.55,offball:.25,decisions:.2}},
        {line:'tech', kind:'header', txt:'传中球划到门前，你抢在后卫之前腾空而起', need:{heading:.55,jumping:.25,offball:.2}},
        {line:'tech', kind:'open', txt:'你在禁区右侧一个很小的角度里挤出了起脚空间', need:{finishing:.55,technique:.25,decisions:.2}},
        {line:'body', kind:'header', txt:'队友从边路传中，你挤到后卫身前', need:{jumping:.4,heading:.3,offball:.3}},
        {line:'mind', kind:'open', txt:'门前一片混战，皮球蹦到你脚下，你顺势就是一脚', need:{finishing:.4,composure:.35,decisions:.25}},
        {line:'body', kind:'open', txt:'对方后卫回传力量小了，你抢在门将之前扑向皮球', need:{pace:.45,offball:.3,finishing:.25}}
      ],
      keypass:[
        {line:'tech', txt:'你在禁区前沿拿球，队友从身后插上', need:{passing:.4,technique:.6}},
        {line:'mind', txt:'你背身接球，感觉到身后有人在跑', need:{passing:.35,technique:.35,decisions:.3}},
        {line:'tech', txt:'两名中卫都被你吸引过来，弱侧的队友正在前插', need:{passing:.5,technique:.3,flair:.2}}
      ],
      duel:[
        {line:'body', txt:'长传吊入禁区，你和中卫同时冲向落点', need:{heading:.4,jumping:.35,strength:.25}},
        {line:'body', txt:'你背身扛住对方的后卫，两个人从前场一路缠到禁区弧顶', need:{strength:.5,jumping:.25,offball:.25}},
        {line:'body', txt:'门将出击摘球，你不躲不闪，迎着他也跳了起来', need:{jumping:.45,strength:.3,composure:.25}}
      ]
    }
  },
  边锋:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在边线拿球，抬头观察队友的跑位', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'tech', txt:'你和边后卫做撞墙配合，寻求配合推进', need:{passing:.3,technique:.3,teamwork:.4}},
        {line:'mind', txt:'对方边后卫贴上来，你观察他的站位找空当', need:{decisions:.5,dribbling:.3,technique:.2}},
        {line:'tech', txt:'你在肋部和队友连续一脚出球，把对方的防守牵来牵去', need:{passing:.4,technique:.35,teamwork:.25}}
      ],
      dribble:[
        {line:'tech', txt:'你在边路停下来，一对一面对着贴上来的防守球员', need:{dribbling:.5,pace:.3,technique:.2}},
        {line:'tech', txt:'你把球往内侧一拨，想用一个变向过掉面前的防守球员', need:{dribbling:.45,technique:.3,pace:.25}},
        {line:'body', txt:'你沿边线全速冲刺，追防的人紧跟不放', need:{pace:.6,stamina:.25,strength:.15}},
        {line:'tech', txt:'你连续两个假动作，对方的重心已经被你晃开', need:{dribbling:.5,technique:.3,flair:.2}}
      ],
      offball:[
        {line:'mind', txt:'你内收肋部，把边路空间留给套上的队友', need:{decisions:.4,teamwork:.3,workrate:.3}},
        {line:'body', txt:'队友拿球，你沿边路前插准备接应', need:{pace:.45,stamina:.25,workrate:.3}},
        {line:'mind', txt:'弱侧的球正在转移，你悄悄绕到对方边后卫身后', need:{decisions:.45,pace:.3,workrate:.25}}
      ],
      defend:[
        {line:'tech', txt:'对方的边后卫一路套上来了，你转身往自己的位置跑', need:{workrate:.45,stamina:.25,composure:.3}},
        {line:'mind', txt:'对手从边路打出反击，你从前面一路回追补到位置', need:{workrate:.4,composure:.35,pace:.25}},
        {line:'body', txt:'对方边锋想从你这一侧起速，你横移一步卡住内线', need:{pace:.4,workrate:.35,strength:.25}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'你从边路内切晃开一名防守球员，在禁区前沿把球摆正', need:{finishing:.5,technique:.25,decisions:.25}},
        {line:'mind', kind:'open', txt:'你趟球加速过掉最后一名后卫，面对门将', need:{dribbling:.45,pace:.3,decisions:.25}},
        {line:'tech', kind:'open', txt:'反击中你在远端拿到球，直接起脚', need:{finishing:.55,technique:.25,decisions:.2}},
        {line:'tech', kind:'open', txt:'你内切后突然起脚兜射，皮球划向球门远角', need:{finishing:.5,technique:.3,composure:.2}},
        {line:'mind', kind:'open', txt:'对方边后卫身后一片开阔，你接直塞长驱直入', need:{pace:.45,dribbling:.3,finishing:.25}}
      ],
      keypass:[
        {line:'tech', txt:'你下底起球，传中找禁区里的队友', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'tech', txt:'你在肋部持球，看到一条通向禁区里的直线', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'mind', txt:'你内切吸引防守，把球分给空当里的队友', need:{dribbling:.3,teamwork:.35,decisions:.35}},
        {line:'tech', txt:'你带到禁区角上，倒三角回敲给弧顶的队友', need:{passing:.45,technique:.3,decisions:.25}}
      ],
      duel:[
        {line:'body', txt:'对方后卫贴身防守，你用爆发力强吃', need:{pace:.5,dribbling:.3,strength:.2}},
        {line:'body', txt:'边线附近你被前后夹击，想从人缝里把球带出去', need:{dribbling:.45,strength:.3,composure:.25}}
      ]
    }
  },
  中场:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在中圈附近接球，抬头寻找出球点', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你回撤到两名中卫身前，把出球的责任接过来', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'body', txt:'对手从背后压上来抢球，你用肩膀把他扛开半步', need:{strength:.45,technique:.35,decisions:.2}},
        {line:'tech', txt:'你把球横向转移，试图调动对方防线', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'mind', txt:'对方逼抢围了上来，你提前把球分去弱侧', need:{decisions:.45,passing:.35,vision:.2}}
      ],
      dribble:[
        {line:'tech', txt:'你在中场持球，面前是两名防守球员', need:{dribbling:.4,technique:.3,decisions:.3}},
        {line:'body', txt:'你带球向前，对手从侧后方追上来', need:{strength:.35,dribbling:.35,pace:.3}},
        {line:'tech', txt:'你接球顺势转身，把上抢的人甩在身后', need:{technique:.45,dribbling:.3,decisions:.25}}
      ],
      offball:[
        {line:'mind', txt:'你横向移动，寻找队友传球的角度', need:{workrate:.4,teamwork:.3,decisions:.3}},
        {line:'body', txt:'队友在边路持球，你朝禁区方向前插', need:{pace:.35,workrate:.35,decisions:.3}},
        {line:'body', txt:'球权刚丢，你从中场转身全速往回追', need:{workrate:.4,stamina:.3,decisions:.3}},
        {line:'mind', txt:'你压到禁区弧顶等第二落点，眼睛盯着混战里的球', need:{decisions:.4,workrate:.3,vision:.3}}
      ],
      defend:[
        {line:'tech', txt:'对方中场带着球往前压，你迎上去把距离收短', need:{tackling:.45,decisions:.3,strength:.25}},
        {line:'mind', txt:'对手断球就打反击，你咬牙从后面追了上去', need:{decisions:.4,workrate:.35,tackling:.25}},
        {line:'body', txt:'第一点被顶出来，你和对手同时冲向中场那个第二落点', need:{strength:.4,workrate:.3,tackling:.3}},
        {line:'tech', txt:'对方想从你身侧送出直塞，你伸脚把线路封住', need:{tackling:.4,decisions:.35,vision:.25}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'禁区外弹到脚下的球，你调整步点准备起脚', need:{technique:.45,vision:.3,decisions:.25}},
        {line:'tech', kind:'open', txt:'你后插上进入禁区，队友的球正好送到', need:{technique:.45,decisions:.3,workrate:.25}},
        {line:'tech', kind:'open', txt:'你在弧顶迎球怒射，这脚球带着明显的下坠', need:{technique:.5,vision:.25,decisions:.25}},
        /* 1203.16：mind 线后插上 —— 三线等概率机制下 shot 只有 tech 线
           3 条，被 keypass 5 条稀释到每场 0.5 次。补一条 mind 线让
           后插上射门在两条线里都能出现（现实前腰的招牌得分方式）。 */
        {line:'mind', kind:'open', txt:'你看准防线身后的空当，从后排突然前插，接球时已经直面球门', need:{decisions:.4,workrate:.35,technique:.25}}
      ],
      keypass:[
        {line:'tech', txt:'你在中场把球控住，前方的队友已经开始向前跑', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'mind', txt:'你转身摆脱，抬头看到一条直线上的空当', need:{passing:.35,technique:.35,decisions:.3}},
        {line:'tech', txt:'你在肋部持球，对方的防线正在收缩', need:{passing:.35,technique:.35,teamwork:.3}},
        {line:'mind', txt:'对方防线站得很平，你瞄着中卫之间的缝隙', need:{vision:.45,passing:.35,decisions:.2}},
        {line:'tech', txt:'你不停球直接挑传身后，前锋正在启动', need:{passing:.45,vision:.3,technique:.25}}
      ],
      tackle:[
        {line:'tech', txt:'对方中场带球突破，你压低重心准备下脚', need:{tackling:.5,decisions:.3,strength:.2}},
        {line:'mind', txt:'对方直塞打身后，你与前锋拼速度', need:{decisions:.4,tackling:.3,strength:.3}},
        {line:'tech', txt:'对方核心在弧顶拿球转身，你抢在他出球前贴了上去', need:{tackling:.45,decisions:.35,workrate:.2}}
      ],
      duel:[
        {line:'body', txt:'一个高球落下来，你和对方中场从两边同时冲向同一个落点', need:{strength:.5,stamina:.3,decisions:.2}},
        {line:'body', txt:'中场绞杀，你和对方后腰肩膀抵着肩膀抢同一个球', need:{strength:.5,workrate:.3,tackling:.2}}
      ]
    }
  },
  边后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在边线拿球，观察前场接应点', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你把球横传给中卫搭档，稳住节奏', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你在边路拿到球，身前有一大片空当可以推进', need:{pace:.5,stamina:.25,decisions:.25}},
        {line:'mind', txt:'对方逼抢上来了，你和门将做了个回传再前插', need:{decisions:.4,passing:.35,composure:.25}}
      ],
      offball:[
        {line:'body', txt:'边锋内收，你套边前插拉宽阵型', need:{workrate:.4,pace:.35,decisions:.25}},
        {line:'mind', txt:'你回撤接应门将出球，给后场多一个出球点', need:{decisions:.4,technique:.3,composure:.3}},
        {line:'body', txt:'球队整体压上，你沿着边线一路跟进到前场', need:{stamina:.4,workrate:.35,pace:.25}}
      ],
      defend:[
        {line:'tech', txt:'对方边锋带着球正面朝你的防区冲过来', need:{tackling:.4,composure:.3,marking:.3}},
        {line:'body', txt:'对手一脚直塞打到身后，你只能转身狂奔回追', need:{pace:.5,positioning:.3,composure:.2}},
        {line:'mind', txt:'对方的边锋放慢脚步准备内切，你抢先横移半步封住线路', need:{composure:.45,positioning:.3,marking:.25}},
        {line:'body', txt:'对方想打你身后，你提前退了两步护住纵深', need:{positioning:.45,pace:.3,decisions:.25}}
      ]
    },
    big:{
      cross:[
        {line:'tech', txt:'你沿边线一路套到对方底线，中路已经有人包抄', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你在前场右侧四十五度角站定，队友在禁区里招手', need:{passing:.45,technique:.3,decisions:.25}},
        {line:'tech', txt:'你高速带球下底，赶在封堵之前把球扫向门前', need:{passing:.4,pace:.3,technique:.3}}
      ],
      keypass:[
        {line:'tech', txt:'球权转换，你在中场拿球观察前场', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你从边路内收到肋部，抬头看到对方防线顶得太高', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'mind', txt:'你套上后没有起球，倒三角回给禁区弧顶', need:{passing:.4,decisions:.35,technique:.25}}
      ],
      tackle:[
        {line:'body', txt:'对方边锋加速突破，你从侧面下脚', need:{tackling:.5,composure:.3,pace:.2}},
        {line:'body', txt:'对手传中飞向门前，你奋力回追门线', need:{composure:.35,jumping:.3,decisions:.35}},
        {line:'tech', txt:'对方边锋连续晃动想内切，你且退且看准下脚时机', need:{tackling:.45,composure:.35,decisions:.2}}
      ],
      duel:[
        {line:'body', txt:'对方的边锋贴着你站定，摆明了要一对一强吃这边', need:{composure:.35,marking:.35,pace:.3}},
        {line:'body', txt:'后点高球飞来，你和对方边锋同时起跳争这一点', need:{jumping:.4,strength:.3,marking:.3}}
      ]
    }
  },
  后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在后场拿球，对方前锋压了上来', need:{passing:.55,composure:.45}},
        {line:'tech', txt:'你把球往前一推，起脚把球吊向前场那个没人盯的队友', need:{passing:.6,decisions:.4}},
        {line:'mind', txt:'你抬头扫了一眼前场的站位，手里把球来回倒了两下', need:{decisions:.45,passing:.25,composure:.3}},
        {line:'tech', txt:'对方逼抢围上来，你一脚出球把球分去边路', need:{passing:.5,composure:.3,decisions:.2}}
      ],
      offball:[
        {line:'mind', txt:'你盯着对方前锋的位置，指挥队友前压', need:{marking:.5,composure:.35,decisions:.15}},
        {line:'mind', txt:'对方准备反越位，你在观察他们的站位', need:{positioning:.4,composure:.35,marking:.25}},
        {line:'mind', txt:'角球防守，你在门线前站定，盯着自己该盯的人', need:{marking:.45,positioning:.35,composure:.2}}
      ],
      defend:[
        {line:'body', txt:'对方前锋背身拿球，你贴上去缠住他', need:{marking:.35,composure:.35,strength:.3}},
        {line:'body', txt:'对手一脚直塞从你身边穿过去，你立刻转身往回追', need:{pace:.4,positioning:.3,composure:.3}},
        {line:'tech', txt:'对方中场带着球压过来，正好撞进你的防区', need:{tackling:.4,composure:.3,strength:.3}},
        {line:'body', txt:'对手把球吊到门前，你和对方的前锋挤在同一块地方', need:{marking:.3,jumping:.35,strength:.35}},
        {line:'mind', txt:'对方想打身后，你挥手让整条防线一起后撤', need:{positioning:.45,decisions:.3,composure:.25}}
      ]
    },
    big:{
      header:[
        {line:'body', kind:'header', txt:'角球开向小禁区，你从后点启动冲向前点', need:{heading:.45,strength:.25,jumping:.3}},
        {line:'body', kind:'header', txt:'任意球吊进禁区，你在人堆里一点点往落点挤', need:{heading:.4,strength:.3,jumping:.3}},
        {line:'body', kind:'header', txt:'战术角球开出，你从点球点附近迎球冲顶', need:{heading:.4,jumping:.35,offball:.25}}
      ],
      tackle:[
        {line:'body', txt:'对方前锋单刀杀入禁区，你从侧面追赶', need:{tackling:.5,composure:.3,pace:.2}},
        {line:'mind', txt:'一个高球飞向禁区，你一边后退一边判断它会落在哪', need:{heading:.35,positioning:.35,strength:.3}},
        {line:'body', txt:'对手在你面前调整步点，你伸腿准备封堵', need:{tackling:.45,composure:.35,aggression:.2}},
        {line:'tech', txt:'对方前锋晃开门将，你在门线上飞身堵抢眼', need:{tackling:.4,composure:.4,positioning:.2}}
      ],
      keypass:[
        {line:'tech', txt:'球权刚换手，你在后场拿到球，先抬头看了看前场', need:{passing:.5,decisions:.5}},
        {line:'tech', txt:'你在后场持球，前面的队友已经开始往前跑了', need:{passing:.4,decisions:.3,marking:.3}},
        {line:'mind', txt:'对方防线压得很高，你瞄着他们身后的开阔地', need:{passing:.45,decisions:.35,composure:.2}}
      ],
      duel:[
        {line:'body', txt:'对方高中锋背身要球，你贴在他身后', need:{marking:.4,composure:.35,strength:.25}},
        {line:'body', txt:'长传过来，你和对方前锋同时冲向落点', need:{jumping:.4,heading:.3,strength:.3}},
        {line:'body', txt:'对方中锋用身体倚住你，想把球做给插上的队友', need:{strength:.45,marking:.35,composure:.2}}
      ]
    }
  }
};

/* ---------- 定位球事件池（按 SETPIECE_TASK 注入） ----------
   1203.9 职责二分：
   taker 主罚手：不起脚打门，全部是「把球送进禁区」的传球事件，
     吃 传球+技术+决断 —— 定位球从此是纯助攻来源
   target 得分手：有人主罚时冲禁区抢点，吃 弹跳+头球+力量 ——
     定位球从此是纯进球来源 */
const SETPIECE_EVENTS={
  taker:{
    big:{
      setpiece:[
        /* 全部为传球分支：落点、时机、脚法，看传球+技术+决断 */
        {line:'tech', kind:'fkpass', pass:true, txt:'任意球的角度适合传中，你抬手示意队友往前点跑', need:{passing:.4,technique:.35,decisions:.25}},
        {line:'tech', kind:'corner', pass:true, txt:'这个角球由你来开，你抱起球走到角旗边，扫了一眼禁区', need:{passing:.4,technique:.35,decisions:.25}},
        {line:'tech', kind:'corner', pass:true, txt:'战术角球：你短传给队友，重新组织进攻', need:{passing:.35,technique:.3,decisions:.35}},
        {line:'tech', kind:'corner', pass:true, txt:'补时阶段的角球，连门将都压进了对方禁区', need:{passing:.4,technique:.3,composure:.3}},
        {line:'tech', kind:'fkpass', pass:true, txt:'你把任意球搓向小禁区，球速不快，但落点谁都没想到', need:{passing:.45,technique:.35,decisions:.2}},
        {line:'tech', kind:'corner', pass:true, txt:'角旗边的风有点大，你压住球摆好，等队友跑出空当', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', kind:'fkpass', pass:true, txt:'距离球门有点远，你招呼中卫压上来，把球吊向他的头顶', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', kind:'corner', pass:true, txt:'你朝禁区里打了个手势，角球贴着前点旋了进去', need:{passing:.45,technique:.35,decisions:.2}}
      ]
    }
  },
  target:{
    big:{
      setpieceHeader:[
        {line:'body', kind:'header', txt:'角球从角旗划出来，你从禁区外加速冲向前点', need:{heading:.4,strength:.3,jumping:.3}},
        {line:'body', kind:'header', txt:'任意球吊向小禁区，你在人堆里挪着脚步找落点', need:{heading:.4,strength:.3,jumping:.3}},
        {line:'body', kind:'header', txt:'传球飞向后点，你看了一眼就朝那个方向冲过去', need:{heading:.35,offball:.3,decisions:.35}},
        {line:'body', kind:'header', txt:'禁区里一片混战，球在脚下乱弹，你在小禁区边缘先碰到它', need:{strength:.35,offball:.3,heading:.35}},
        {line:'body', kind:'header', txt:'角球开向点球点，你甩开盯防的人迎球起跳', need:{jumping:.4,heading:.35,strength:.25}}
      ]
    }
  }
};

/* 防守综合能力（用于计算对手期望进球），按位置取可用属性。
   1203：防守位置（CB/WB）与防守角色（DM）的权重整体上调 ——
   这些位置就是干这个的，个人防守质量对球队失球的影响理应最大；
   进攻位置只保留象征性的回防贡献。 */
const POS_DEF_NEED={
  前锋:{strength:.3,pace:.25,offball:.15},
  边锋:{pace:.3,stamina:.3,decisions:.25},
  中场:{tackling:.5,decisions:.35,stamina:.3},
  边后卫:{tackling:.5,pace:.4,marking:.5},
  后卫:{tackling:.55,marking:.55,strength:.45,positioning:.4}
};

/* ---------- 评分系统：按位置差异化的加减分 ----------
   事件类型与 MATCH_EVENTS 对齐；tackle 由 defend/tackle/setpieceHeader 共用。

   v1133 重构：原表「进球 +0.50、助攻 +0.36」的杠杆太低，而每场有 10 个
   关键点、其中 3~4 个是射门以外的噪声事件（跑位/传球/盘带，增量 ±0.06~0.12，
   正负几乎对冲）。结果是整条评分曲线被压在 6.3~6.9 的窄带里：
   实测 27 球赛季场均只有 6.69，帽子戏法也只有 8.7 —— 与真实转播评分
   （27 球前锋 ≈ 7.3~7.6，帽子戏法 ≈ 9.5+）完全脱钩。

   1203 攻防平衡：v1133 把进攻杠杆抬起来之后，防守端没跟上 ——
   关键防守只有 +0.30~0.34，防守球员整季评分被进攻球员压一头。
   这一版把防守的「决定性时刻」也抬到同一量级：
   · 关键防守 block：中场 .30→.40 / 边后卫 .32→.42 / 后卫 .34→.44
   · 零封加成（engine）：防守位置出场 ≥60' 且球队零封 +0.30
   · 防守支柱加成（engine）：关键防守+封堵 ≥6 次 +0.25
   · 进球 .72→.68 / 助攻 .50→.46 微降：进球仍是最高杠杆，但不再一家独大
   · 失误丢球维持重罚：防守是高风险高回报，不是无脑刷分

   1203.12 攻防评分校对（探针 tools/_probe-rating.js 实测驱动）：
   ------------------------------------------------------------
   上一版只抬了 block（决定性防守），却漏了**常规防守处理**的杠杆。
   实测 3.5★ 英超：前锋均分 6.41 / 中卫 6.03，差 0.38 分。逐项分解：
     · 关键点净分  前锋 −0.09/场  中卫 −0.37/场   ← 差 0.28，占七成
     · 背景失球    前锋 −0.016    中卫 −0.077     ← 差 0.06
     · 赛果 + 压分 其余
   各位置事件成功率都在 45~50%，**没有系统性差异** —— 问题纯粹是
   「失败扣分 / 成功加分」的倍率：防守 3.3x，进攻 2.4x。而 defend
   占中卫关键点的一半（4.0 次/场），于是整条曲线被结构性压低。

   本版原则：**常规处理的奖惩按位置对称，决定性时刻保留高杠杆。**
   · 防守 good/bad 收敛到 ≈1:1.4（与进攻 pass/duel 同量级），
     concede（个人失误直接丢球）维持 −.28~−.32 重罚不动 ——
     高风险高回报的设计意图保留，罚的是「失误丢球」不是「没断下来」
   · 后卫/边后卫的 pass 从 +.04/−.14 提到 +.06/−.11：
     出球是中卫的本职工作，不该比前锋的传球更吃亏
   · start 统一 6.5：engine 旧版硬编码 starter?6.5:6.4，
     表里的 6.3 从来没被读过（死值），现在 engine 真读 RR.start
   · DEF_PILLAR_COUNT 3→2：注释声称「顶级防守者约 1/3 场次达成」，
     实测只有 4%（tackles 仅在 35% 的成功防守里计数，均值 0.79 次/场）*/
const RATING_RULES={
  前锋:{
    start:6.5, min:4.2,
    shot:{goal:.68, created:.16, missBig:-.30, bad:-.13},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.46, created:.18, bad:0},
    dribble:{good:.10, bad:-.14},
    pass:{assist:.42, good:.05, bad:-.12},
    duel:{good:.08, bad:-.12},
    missBigChance:.20
  },
  边锋:{
    start:6.5, min:4.2,
    shot:{goal:.66, created:.16, missBig:-.28, bad:-.13},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.48, created:.20, bad:0},
    dribble:{good:.12, bad:-.13},
    pass:{assist:.44, good:.05, bad:-.12},
    defend:{block:.24, good:.08, bad:-.12, concede:-.28},
    duel:{good:.08, bad:-.12},
    missBigChance:.20
  },
  中场:{
    start:6.5, min:4.2,
    shot:{goal:.68, created:.16, missBig:-.28, bad:-.14},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.46, created:.20, bad:0},
    dribble:{good:.09, bad:-.12},
    pass:{assist:.40, good:.06, bad:-.10},
    tackle:{block:.40, good:.11, bad:-.13, concede:-.28},
    defend:{block:.34, good:.10, bad:-.12, concede:-.28},
    duel:{good:.08, bad:-.12},
    missBigChance:.20
  },
  边后卫:{
    start:6.5, min:4.2,
    cross:{assist:.46, created:.20, bad:-.13},
    offball:{good:.04, bad:-.05},
    keypass:{assist:.42, created:.16, bad:-.09},
    pass:{assist:.38, good:.06, bad:-.11},
    tackle:{block:.50, good:.12, bad:-.14, concede:-.30},
    defend:{block:.38, good:.11, bad:-.13, concede:-.30},
    duel:{good:.09, bad:-.13},
    missBigChance:.15
  },
  后卫:{
    start:6.5, min:4.2,
    header:{goal:.70, created:.16, missBig:-.24, bad:-.14},
    offball:{good:.04, bad:-.05},
    keypass:{assist:.42, created:.16, bad:-.09},
    pass:{assist:.38, good:.06, bad:-.11},
    tackle:{block:.52, good:.12, bad:-.14, concede:-.32},
    defend:{block:.40, good:.11, bad:-.13, concede:-.32},
    duel:{good:.10, bad:-.13},
    missBigChance:.15
  }
};

/* ---------- 防守决定性加成（1203，engine 终场结算用） ----------
   防守球员的价值不在数据栏里，而在「比赛没丢球」这件事上。
   · 零封加成：防守位置（后卫/边后卫）或防守角色（DM）出场 ≥60' 且零封
   · 防守支柱：单场关键防守 ≥2 次
   · 零封贡献：contribution.def 里按场计入，赛季评级不再只认进球助攻

   1203.12：门槛 3→2。注释原写「顶级防守者约 1/3 场次达成」，
   探针实测 3.5★ 中卫只有 4% —— 因为 tackles 只在 35% 的成功防守里
   计数（1203 把关键防守比例从 0.6 收到 0.35 以压抢断总数），
   场均 0.79 次，≥3 几乎不可能。门槛降到 2 后达成率约 18%，
   这条「不依赖进球助攻的加分路」才真的存在。
   加成幅度同步 .40/.30 → .32/.24：门槛放宽后两条常同时命中
   （4.5★ 边翼卫零封率 35%），旧幅度会让顶级防守者反超顶级射手
   0.17 分 —— 方向反了。现在是「顶级防守者 ≈ 顶级射手 + 0.05」。 */
const DEF_CLEAN_SHEET_BONUS=0.32;      /* 零封评分加成 */
const DEF_CLEAN_SHEET_MIN=60;          /* 零封加成的最低出场分钟 */
const DEF_PILLAR_COUNT=2;              /* 防守支柱门槛（关键防守次数，实测约 1/5 场次达成） */
const DEF_PILLAR_BONUS=0.24;           /* 防守支柱评分加成 */
const DEF_CS_CONTRIB=1.6;              /* 零封的防守贡献值（零封是防守球员最硬的产出） */
const DEF_CS_POSITIONS=['后卫','边后卫'];
/* 1203.16：全能中场进零封白名单。B2B 是防守体系的一部分（现实里
   坎特/亚亚·图雷的零封都算防守产出），旧版只认 DM，box2box 一季
   抢断 19 次却拿不到任何零封回报 —— 三条产出路全被堵死。 */
const DEF_CS_ROLES=['DM','box2box'];
/* 防守统治（1203.16）：关键防守 ≥3 次 = 一己之力掐死对方进攻，
   对标进攻端的帽子戏法跳分通道。旧版防守高光只有支柱 +0.24 /
   零封 +0.32 两个小杠杆，DM/box2box 均分被压在 6.8，S 级不可达。
   门槛 3 而不是 4：实测 4.5★ DM 关键防守 0.67 次/场，≥4 的场次
   只有 0.3%（泊松尾部），大奖形同虚设；≥3 约 3~4% 场次，
   与前锋帽子戏法的稀有度同量级。支柱（≥2）照发，统治再叠一层。 */
const DEF_DOMINATE_COUNT=3;
const DEF_DOMINATE_BONUS=0.45;

/* 赛果一次性修正（按净胜球）：小胜 +0.2 / 大胜(≥3) +0.5 / 同理负向 */
function resultRatingAdj(my,opp){
  const d=my-opp;
  if(d===0) return 0;
  const mag=Math.abs(d)>=3?0.5:0.2;
  return d>0?mag:-mag;
}

/* ---------- 非关键点文案 ----------
   1203.8 扩充：14→30 句。都是「你在场上」的具体瞬间，
   不写数值、不写解说腔，让两次关键镜头之间的空白也有画面。 */
const FILLER_TEXTS=[
  '双方在中场反复拉锯，球权不断易手。',
  '你不断跑动寻找空间，队友在后场倒脚。',
  '比赛节奏很快，攻防转换一波接一波。',
  '教练在场边大声提醒你注意站位。',
  '看台上的助威声一浪高过一浪。',
  '对手把防线收得很深，你在外围耐心传导。',
  '你回撤到中场接应，帮球队把球控住。',
  '场上的对抗越来越激烈，每一次拼抢都不留余地。',
  '一次界外球，双方球员在边线附近挤成一团。',
  '你在场上调整呼吸，草皮上已经满是鞋钉印。',
  '边裁举旗，一次无关紧要的越位中断了攻势。',
  '对方门将慢吞吞地摆好球，比赛短暂停顿。',
  '你朝队友喊了句什么，他朝你点了点头。',
  '雨点落在球场上，皮球的滚动速度快了一点。',
  '对手在中圈附近倒脚，你们的阵型整体横移了两步。',
  '一次边线球快发，对手想打你们立足未稳，被中卫顶了出来。',
  '你弯腰系紧鞋带，顺便扫了一眼对方防线的站位。',
  '场边第四官员举起补时牌之前，比赛先被一次犯规打断。',
  '对方后腰拿球时总要多带一步，你们的逼抢就是冲着他去的。',
  '门将大脚开向前场，第一点被对方顶到，第二点乱成一团。',
  '看台上有节奏的鼓点响起来，主队球迷在带动声浪。',
  '你在无球时被拽了一下球衣，裁判没有表示，你摊了摊手。',
  '对方主帅站在指挥区边缘，冲着场内比划压上的手势。',
  '球在两边来回转移，谁也没找到向前的那条线。',
  '一次拼抢后你们俩都倒在草皮上，又几乎同时爬起来。',
  '教练趁死球把你叫到场边，两句叮嘱，拍拍你的后背。',
  '对手开出战术角球，倒了两脚又被逼回边线。',
  '你抹了把脸上的汗，球衣后背已经湿透了一片。',
  '场边的球童把球抛回来，对方想快发，被哨声拦下。',
  '转播镜头扫过看台，有球迷举着印你名字的围巾。'
];

/* ---------- 训练过场文案 ---------- */
const TRAIN_CINE_TEXTS={
  body_basic:['力量房基础训练','慢跑与拉伸储备','核心稳定练习'],
  body_focus:['折返跑与冲刺练习','对抗与卡位训练','弹跳与争顶专项'],
  tech_basic:['传接球基本功','射门脚法打磨','控球与处理球'],
  tech_focus:['定位球专项演练','终结冷静度训练','长传与直塞精度'],
  mind_basic:['录像分析与阅读比赛','站位与跑动路线讲解','决策反应训练'],
  mind_focus:['关键球处理模拟','高压情境决策','无球跑动时机']
};
const REST_CINE_TEXTS=['恢复性休息','按摩放松与理疗','自由活动调整','充分睡眠恢复'];

/* ---------- 成就表 ---------- */
const ACHIEVEMENTS=[
  {id:'first_goal', name:'处子球', desc:'打进职业生涯第一球'},
  {id:'hat_trick', name:'帽子戏法', desc:'单场打进3球'},
  {id:'five_goal', name:'五子登科', desc:'单场打进5球'},
  {id:'first_trophy', name:'首个冠军', desc:'赢得第一个联赛冠军'},
  {id:'top_tier_champ', name:'顶级联赛冠军', desc:'赢得英超冠军'},
  {id:'promoted', name:'升级功臣', desc:'随队升级'},
  {id:'motm_10', name:'全场最佳', desc:'单场评分 8.5+'},
  {id:'rating_9', name:'满分表现', desc:'单场评分 9.0+'},
  {id:'season_20', name:'赛季20球', desc:'单赛季打进20球'},
  {id:'season_30', name:'金靴级', desc:'单赛季打进30球'},
  {id:'season_15a', name:'助攻王', desc:'单赛季送出15次助攻'},
  {id:'star4', name:'队内核心', desc:'综合评级达到 4★'},
  {id:'star5', name:'家喻户晓', desc:'综合评级达到 5★ 且效力英超'},
  {id:'big_club', name:'豪门之路', desc:'效力英超球队'},
  {id:'career_50', name:'球王附体', desc:'职业生涯 150 球 + 150 助攻'},
  {id:'one_club', name:'一人一城', desc:'生涯只效力于一支球队'},
  {id:'legend', name:'传奇退役', desc:'超过 5 个赛季获得 S 级评价'},
  /* 1203 Phase C：杯赛成就 */
  {id:'cup_first', name:'杯赛冠军', desc:'赢得第一个杯赛冠军'},
  {id:'fa_win', name:'足总杯之王', desc:'赢得足总杯冠军'},
  {id:'lc_win', name:'联赛杯冠军', desc:'赢得联赛杯冠军'},
  {id:'shield_win', name:'社区盾', desc:'赢得社区盾'},
  {id:'giant_kill', name:'巨人杀手', desc:'杯赛淘汰高两级别以上的对手'},
  {id:'cup_double', name:'双冠王', desc:'同一赛季联赛与杯赛双冠'},
  {id:'pen_hero', name:'点球英雄', desc:'点球大战中罚进制胜点球'}
];
