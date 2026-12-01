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
    {id:'poacher',  name:'抢点型', tag:'终结',
     desc:'禁区里的猎手：<b>射门、头球、无球跑动</b>是吃饭本事，第一时间出现在球该到的地方。'},
    {id:'target',   name:'支点型', tag:'对抗',
     desc:'前场的轴：<b>力量、弹跳、头球</b>扛住中卫，背身做球、争顶头球都是你的戏份。'},
    {id:'false9',   name:'伪九号', tag:'回撤',
     desc:'假装是中锋的组织者：<b>才华、传球、盘带</b>回撤到中场拿球，把对方中卫拉出禁区，进球助攻两开花。'}
  ],
  边锋:[
    {id:'insidef',  name:'内锋', tag:'爆点',
     desc:'逆足边锋：<b>盘带、速度、射门</b>内切打门，从边路杀进禁区完成最后一击。'},
    {id:'winger',   name:'边锋', tag:'下底',
     desc:'传统边锋：<b>速度、盘带、传中</b>沿边路走廊下底起球，把炮弹送到中锋头上。'},
    {id:'wideAM',   name:'边前腰', tag:'内收',
     desc:'边路组织者：<b>才华、传球、技术</b>内收到肋部接球，用直塞和转移调度全场。'}
  ],
  中场:[
    {id:'AM',       name:'组织核心', tag:'大脑',
     desc:'球队节拍器：<b>传球、视野、技术</b>掌控节奏，进攻从他脚下发起，助攻是主要产出。'},
    {id:'box2box',  name:'全能中场', tag:'B2B',
     desc:'禁区到禁区：<b>工作投入、团队合作、耐力</b>两头跑，攻防两端都有你的身影。'},
    {id:'DM',       name:'后腰', tag:'屏障',
     desc:'中场屏障：<b>抢断、决断、工作投入</b>断球扫荡，把危险掐死在萌芽里。'}
  ],
  后卫:[
    {id:'stopper',  name:'上抢后卫', tag:'绞杀',
     desc:'防线上的獒犬：<b>抢断、力量、速度</b>主动上压逼抢，在对方拿球转身前下脚。'},
    {id:'ballplaying',name:'拖后后卫', tag:'兜底',
     desc:'防线最后一道闸：<b>盯人、决断、冷静</b>沉在防线身后兜底，靠站位和判断化解单刀。'}
  ],
  边后卫:[
    {id:'wingback', name:'边翼卫', tag:'套边',
     desc:'边路走廊：<b>速度、耐力、传球</b>套上套下，传中落点是主要输出，防守靠队友补位。'},
    {id:'fullback', name:'边后卫', tag:'稳妥',
     desc:'防守优先：<b>抢断、决断、盯人</b>先守好后脚，进攻见缝插针，永远不丢自己的位置。'}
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
   每个角色的关键属性（用户拍板）：
   抢点：射门/速度(原头球)/决断(原镇定)；支点：力量/决断(原无球)+射门头球各 12%；
   伪九号：射门10%/决断8%/传球10%/技术12%；内锋不变(盘带/速度/射门)；
   边锋不变；边前腰：决断12%/传球14%/盘带10%/速度10%；
   前腰：传球12%/技术12%/决断10%/射门9%；全能：团队合作8%/传球10%/力量10%/工作投入12%；
   后腰：传球10%/力量12%/镇定；上抢：力量12%/侵略性10%；拖后：站位15%/力量12%/抢断10%；
   边翼卫：工作投入15%/决断8%；边后卫：盯人↔抢断互换/镇定12%/速度10% */
const ROLE_WEIGHT_ADJ={
  /* 前锋 */
  poacher:{finishing:+.05,pace:+.05,decisions:+.04,heading:-.04,composure:-.02,offball:+.03,strength:-.03,jumping:-.03},
  target:{strength:+.06,heading:+.08,decisions:+.01,offball:-.05,jumping:+.04,stamina:-.03,flair:-.04,finishing:+.02,pace:-.02,passing:-.03},
  false9:{technique:+.05,passing:+.06,decisions:+.02,offball:+.05,flair:+.03,finishing:-.06,heading:-.05,jumping:-.04,composure:+.03},
  /* 边锋 */
  insidef:{dribbling:+.06,pace:+.05,finishing:+.05,technique:+.03,passing:-.03,workrate:-.03,teamwork:-.04},
  winger:{pace:+.06,dribbling:+.04,passing:+.05,workrate:+.03,teamwork:+.03,composure:-.03,technique:-.03},
  wideAM:{technique:+.06,passing:+.06,decisions:+.05,teamwork:+.04,dribbling:+.02,pace:+.02,workrate:-.04,finishing:-.04,strength:-.03},
  /* 中场：越靠前越偏策应（组织核心=纯策应，后腰=纯防守） */
  AM:{passing:+.06,vision:+.07,technique:+.05,decisions:+.04,teamwork:+.03,dribbling:-.02,tackling:-.06,strength:-.04,jumping:-.03,stamina:-.02},
  box2box:{workrate:+.06,teamwork:+.04,passing:+.02,stamina:+.05,strength:+.05,tackling:+.03,technique:-.03,vision:-.03},
  DM:{tackling:+.07,strength:+.06,workrate:+.05,decisions:+.03,vision:-.05,technique:-.04,dribbling:-.04,jumping:-.03,passing:-.02},
  /* 后卫 */
  wingback:{workrate:+.07,passing:+.05,pace:+.05,tackling:+.02,decisions:+.01,positioning:-.05,strength:-.04,jumping:-.03},
  fullback:{marking:+.05,tackling:-.02,composure:+.06,pace:+.04,decisions:-.03,aggression:-.03,passing:-.02},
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
   · taker 主罚手：角球/任意球/点球都归你，直接打门或传给队友（随机），吃 射门+传球+技术+决断
   · target 抢点者：有人主罚时你冲禁区，吃 弹跳+头球+无球跑动
   · none 不参与：定位球时间站外场，不产生事件 */
const SETPIECE_TASKS=[
  {id:'taker',  name:'主罚手', tag:'出球',
   desc:'角球、任意球、点球<b>都归你主罚</b>：射门好可以直接打门，传球好可以送进禁区——每个定位球在<b>打门与传球</b>之间随机选择。质量看射门、传球、技术、决断。'},
  {id:'target', name:'抢点者', tag:'轰炸',
   desc:'定位球开进禁区时<b>你去抢点</b>。质量看弹跳、头球、无球跑动——高中锋和铁闸中卫的最佳刷分途径。'},
  {id:'none',   name:'不参与', tag:'旁观',
   desc:'定位球时间<b>站在禁区外</b>，不产生事件也不背防守责任。'}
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

/* ---------- 联赛（3 级，CA 虚量 300 标尺） ----------
   CA = Σ(attr/20 × 权重) × 300 → 全 10 = 150，全 13 = 195，全 16 = 240。
   中位：中乙 130（约全 8.7）/ 中甲 165（约全 11）/ 中超 200（约全 13.3）。
   sd=25：±1sd 覆盖 58%~42% 分位，星级换算见引擎 caPercentile。 */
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

/* ---------- 位置选择（英文缩写在文件头 POS_SHORT） ---------- */
const ORIGIN_OPTIONS=[
  {id:'youth', name:'青训球员', tag:'租借', tier:4,
   desc:'18 岁，第 2 级球队青训，首季<b>租借到第 4 级</b>打主力。有母队平台，也有 5 年窗口。'},
  {id:'genius', name:'天才球员', tag:'潜力', tier:5,
   desc:'16 岁，第 5 级弱旅的<b>常规先发</b>，3.5★。起点最低，但 8 年窗口——打出来就被挖走。'},
  {id:'hometown', name:'家乡球员', tag:'即战', tier:3,
   desc:'20 岁，第 3 级下游球队的<b>常规先发</b>。现在就能用，但只剩 3 年成长窗口。'}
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
   xp = 每轮每项属性的经验倍率。总经验 = xp × picks：
     均衡 1.00×4 = 4.00   专项 1.90×2 = 3.80   专精 2.10×1 = 2.10
   v1134 定案（连扫 6 组曲线参数后的结论）：
     专精的价值必须是「集中」而不是「总量」。
     曾经给到 4.80，结果是 17 岁就把射门练满 20 —— 比均衡早 8 岁，
     潜力上限、成熟期、年龄曲线三条设计同时失效。
     降到 2.10 后：单点供给是均衡的 2.1 倍（练一项确实明显更快），
     但总经验只有均衡的一半（所以必须靠「溢出」把满级后的力气
     转投别处，才不会整体偏弱）。这正好把玩家的取舍摆到台面上：
     「要一个 20 的射门，还是要一堆 18」。 */
const TRAIN_NATURES=[
  {id:'basic',   name:'均衡', cost:1, xp:1.00, picks:4, plus:1},
  {id:'focus',   name:'专项', cost:4, xp:1.90, picks:2, plus:2},
  {id:'intense', name:'专精', cost:9, xp:2.10, picks:1, plus:4}
];
/* 经验溢出率：某一项练到潜力上限后，这份训练量有多少比例转投别的属性。
   · 0    = 不溢出（练满就彻底浪费）
   · 1    = 全额溢出（练满等于没损失，潜力墙形同虚设）
   设计取舍：专精只练 1 项，撞墙后如果经验全废，玩家会得出「别练专精」；
   但全额溢出又让潜力上限失去意义。取中间值：专注有代价，但不会被惩罚。 */
const TRAIN_OVERFLOW_RATE=0.30;
/* 训练模块 id 形如 body_basic；由「方向 × 性质」实时拼装 */
function findTrainModule(lineId,natureId){
  const line=TRAIN_LINES.find(l=>l.id===lineId);
  const nature=TRAIN_NATURES.find(n=>n.id===natureId);
  if(!line||!nature) return null;
  return {id:line.id+'_'+nature.id, line:line.id, lineName:line.name,
    nature:nature.id, natureName:nature.name, name:line.name+nature.name,
    cost:nature.cost, xp:nature.xp, picks:nature.picks, plus:nature.plus};
}

/* ---------- 周期训练（天数制 0~6） ----------
   一周 = 6 天（一周一赛）：训练 d 天 + 休息 (6-d) 天。
   收益「递增」：练得越多，单日收益越高（DAY_XP_GAIN），
   但体能消耗也在递增（第 d 天额外消耗 FIT_TRAIN_DAY_EXTRA × d），
   所以长训练必须靠好耐力与后面的休息周来支撑。 */
const WEEK_DAYS=6;
/* v1131：单日训练经验基准从 5 降到 3 —— 旧值下单季 CA 能涨 24，
   三个赛季就到英冠/英超水平，而球队每两年才升一级，能力与联赛脱节
   导致数据爆炸（英乙 42 球）。降到 3 后单季约 +13 CA，
   让「熬出头」的过程回到 6~8 个赛季。 */
const TRAIN_DAY_XP=3;                        /* 单日训练经验基准系数 */
const DAY_XP_GAIN=[1,1.25,1.5,1.8,2.15,2.55,3.0]; /* 第 n 天的收益倍率（递增） */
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
const MATCH_MINUTE_PER_STAMINA=5.2;   /* 每点耐力 ≈ 多踢多少分钟（封顶 90） */

/* ---------- 体能（总量制） ----------
   · 容量 = FIT_CAP_PER_STAMINA × 耐力（耐力 10 → 100 点）
   · 满场消耗 = 联赛固定点数（与耐力无关）：中乙 35 / 中甲 50 / 中超 65
     → 基准耐力（中乙7 / 中甲10 / 中超13）打满正好剩 50%
   · 恢复按「容量的百分比」：休息日 11%/天，训练日基础 9%/天，
     再扣掉当日训练消耗（模块 cost% + 第 d 天额外 1.2%×d）
   · 3 练 3 休（默认）：9×3 − 1.2×6 + 11×3 = 52.8% ≈ 一场消耗 → 刚好回满
   体能只决定「还能踢多久」，不再影响发挥（发挥只由属性决定）。 */
const FIT_CAP_PER_STAMINA=10;
const FIT_MATCH_COST_PT={1:65, 2:50, 3:35, 4:35, 5:35}; /* 英超/英冠/英甲/英乙/全国联赛 满场消耗点数 */
const FIT_RECOVER_REST=11;                      /* 休息日恢复（容量%） */
const FIT_RECOVER_TRAIN=9;                      /* 训练日基础恢复（容量%） */
const FIT_TRAIN_DAY_EXTRA=1.2;                  /* 第 d 个训练日的额外消耗（容量% × d） */
const FIT_LOW_SUB_PCT=40;                       /* 常规先发：体能跌破此值（=「疲惫」档）即被换下 */
const FIT_KEY_SUB_PCT=20;                       /* 核心球员：跌破此值（=「需要休息」档）才被换下 */
/* 体能换人的最早分钟。体能模型下半场只剩约 49%，正好卡在门槛上，
   不加这个栅栏的话先发球员会在 46~48 分钟（下半场第一个关键点）就被换下，
   下半场一个镜头都播不出来。真实比赛因体能换人普遍在 60 分钟后。 */
const FIT_SUB_EARLIEST=60;

/* ---------- 体能档位（每 20% 一档） ----------
   v1135：体能不再对外报具体百分比，只报档位。
   玩家不需要在「剩 63%」上做算术，只需要知道「现在是什么状态」。
   五档对应真实教练的体感描述，边界严格按玩家指定的三点对齐：
     · 完美必须正好覆盖 80~100
     · 需要休息必须正好覆盖 0~20
     · 40% 必须落在「疲惫」——因为换人线就在 40%，
       不能让玩家看到「合格」却已经被换下场
   于是档位是 80~100 / 61~80 / 41~60 / 21~40 / 0~20。
   换人线卡在「进入疲惫的那一刻」（40%），而不是等彻底没电。 */
const FIT_TIERS=[
  {key:'perfect', min:80, name:'完美',     cls:'fit-perfect',
   hint:'状态极佳，敢冲敢抢'},
  {key:'full',    min:61, name:'充足',     cls:'fit-full',
   hint:'正常发挥，能踢满'},
  {key:'ok',      min:41, name:'合格',     cls:'fit-ok',
   hint:'有点沉，还能撑'},
  {key:'tired',   min:21, name:'疲惫',     cls:'fit-tired',
   hint:'明显掉速，该被换下了'},
  {key:'empty',   min:0,  name:'需要休息', cls:'fit-empty',
   hint:'再踢就要受伤了'}
];
/* 体能档位查询：传百分比（0~100），返回 {key,name,cls,hint,min,max,idx} */
function fitTierOf(pct){
  const p=clamp(Math.round(pct),0,100);
  for(let i=0;i<FIT_TIERS.length;i++){
    if(p>=FIT_TIERS[i].min){
      const t=FIT_TIERS[i];
      const max=i===0?100:FIT_TIERS[i-1].min-1;
      return {key:t.key, name:t.name, cls:t.cls, hint:t.hint, min:t.min, max:max, idx:i};
    }
  }
  const last=FIT_TIERS[FIT_TIERS.length-1];
  return {key:last.key, name:last.name, cls:last.cls, hint:last.hint, min:0, max:19, idx:4};
}
/* 档位短标签：给空间紧张的地方（顶栏 / 训练卡片）用 */
function fitTierName(pct){ return fitTierOf(pct).name; }

/* ---------- 比赛通用成长 ----------
   v1132 重新设计：训练与比赛走两条独立的成长线。
     · 训练：吃年龄系数（越老越练不动）——「年轻时靠训练涨得快」
     · 比赛：完全不吃年龄系数，收益只由「联赛级别 × 评分 × 出场时间」决定
   这样 24 岁之后的人不会因为年龄而彻底停止成长：只要还在踢高水平比赛，
   他就还在变强；反过来，待在低级别联赛踢再多年也突破不了上限。
   这正是「英冠吃力 → 必须爬到英超 → 26~28 岁在英超达到 5★」的数值基础。
   旧的 matchGrowth 里有一句 `if(ageFactor(age)<=0) return []`，
   27 岁以后比赛成长直接被清零，球员最强的时候恰好停止进步。 */
const MATCH_GROWTH_BASE=1.05;
/* 联赛级别 → 比赛成长倍率（核心：级别越高收益越大）。
   英超一场的学习量 ≈ 全国联赛的 4.4 倍。
   配合「低级别一场只有 1.0」，玩家想继续变强就必须往上爬 ——
   在英乙踢到 30 岁也摸不到英超 5★，而在英超踢 3 个赛季就能补回来。
   总量（BASE=1.05）是按「26~28 岁到达 5★」倒推校准的：
   BASE 2.2 时 22 岁就摸到英超 5★，太快；
   BASE 1.05 配合训练衰减，把整个爬坡期拉长到 10~12 个赛季。 */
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
/* 战术对关键处理成功率的倍率：仓促 vs 稳。
   v1132：tempo 0.90 → 0.93。原来 -10% 成功率正好抵消了 +25% 的事件量，
   实测加快节奏的进球收益完全蒸发（0.20 vs 0.20），成了「只有代价没有收益」
   的死选项。0.93 让「多打 2 次门」真正换来更多进球，同时保留「失误变多、
   评分变低」的代价——有得有失才叫选择。 */
const TAC_SUCC_RATE={normal:1, tempo:0.93, cautious:1.10};
/* 战术对下半场体能消耗的倍率。
   v1132：1.25/0.75 → 1.12/0.86。原倍率下「加快节奏」多消耗 25% 体能，
   导致提前 5~9 分钟被换下，多余的关键点还没播完人就下场了——
   事件 +20% 的收益被上场时间缩短完全吃掉，变成纯亏损的死选项。 */
const TAC_COST_RATE={normal:1, tempo:1.12, cautious:0.86};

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
    {narrative:'队友在禁区弧顶接球，抬脚之前先瞥了一眼球门',goal:'这一脚抽在皮球的右侧，它绕过门将的指尖钻进死角。'},
    {narrative:'边路传中吊向远点，禁区里两个人同时起跳',goal:'队友抢在防守球员之前顶到球，皮球砸进网窝。'},
    {narrative:'中场断球，一瞬间形成了二打一',goal:'一脚横敲把门将也带了过去，跟上的队友推射空门得手。'},
    {narrative:'角球开到门前，禁区里挤成一团',goal:'乱军之中队友伸脚一捅，皮球从人缝里滚过门线。'},
    {narrative:'队友在三十米外突然起脚远射',goal:'门将扑到了球，可这一脚力量太大，皮球还是滚进球门。'},
    {narrative:'一连串短传把防线拉散，球送到了禁区右侧',goal:'队友推射远角，皮球贴着立柱内侧进网。'},
    {narrative:'队友反越位成功，独自杀入禁区',goal:'面对出击的门将一脚挑射，皮球从门将头顶落进球门。'},
    {narrative:'左路连续两个假动作晃开防守，队友带到了底线',goal:'倒三角回敲到点球点，跟上的队友一脚推射破门。'},
    {narrative:'后卫一脚长传直接找到前场，队友卡住身位',goal:'转身就是一脚抽射，皮球从门将腋下钻了进去。'},
    {narrative:'替补登场的前锋第一次触球就在禁区里',goal:'没有任何调整，直接一脚把球捅进球门。'}
  ],
  /* 我方（side 0）射门未果 */
  teamMiss:[
    {narrative:'队友在禁区外找到空当，起脚就打',miss:'皮球擦着立柱外侧偏出，就差那么几厘米。'},
    {narrative:'边路传中吊到后点，队友已经起跳',miss:'头球顶高了，皮球越过横梁，一直飞向看台。'},
    {narrative:'一次漂亮的直塞打穿了防线，队友单刀',miss:'门将果断弃门出击，伸腿把球挡出了禁区。'},
    {narrative:'队友在禁区里连续晃动，终于闪出角度',miss:'这脚射门被后卫用身体挡了出去，皮球弹回禁区外。'},
    {narrative:'角球开向门前，两队球员挤在门线上',miss:'混战里门将扑到球上，把皮球死死压在门线。'},
    {narrative:'队友在弧顶迎着来球就是一脚凌空',miss:'皮球狠狠砸在横梁上，弹回场内，你抱头不敢相信。'},
    {narrative:'快速反击，前场三打二，队友在中路带球',miss:'最后一传重了半拍，皮球滚到门将脚下。'},
    {narrative:'队友在二十五米外尝试远射',miss:'门将没有脱手，把球稳稳收进怀里，随即开球。'},
    {narrative:'队友从底线附近强行内切，闪开一人',miss:'这一脚打在补防球员的小腿上，皮球弹出底线。'},
    {narrative:'一脚斜长传找到后点，队友头球摆渡回中路',miss:'跟上的队友一脚推射，皮球高出横梁。'}
  ],
  /* 对手（side 1）进球 */
  oppGoal:[
    {narrative:'对手在中场做出一脚直塞，穿透了防线',goal:'前锋单刀推射，皮球从门将腋下钻了进去。'},
    {narrative:'对手在禁区外围来回倒脚，寻找空隙',goal:'突然一脚远射，皮球贴着草皮窜进死角。'},
    {narrative:'角球开出，禁区里一片混乱',goal:'对手在后点包抄，一记头球把球顶进网窝。'},
    {narrative:'对手边路强行突破到底线',goal:'倒三角回敲到点球点，中路跟上的人一脚推射得分。'},
    {narrative:'一次快速反击，对手前锋甩开了防守',goal:'面对门将一脚低射，皮球从门柱边滚进网窝。'},
    {narrative:'对手把球吊进禁区，门将犹豫了一下',goal:'门将出击没碰到球，对手顶进空门。'},
    {narrative:'对手连续两脚传递就打到了禁区前沿',goal:'一脚抽射打在立柱内侧，皮球弹进球门。'},
    {narrative:'门前一片混乱，谁也没能第一时间解围',goal:'对手抢先一步伸脚，把球从人堆里捅进了球门。'},
    {narrative:'对手在我方半场抢断，立刻把球分到边路',goal:'边路球员一路带到禁区角，一脚兜射把球送进远角。'},
    {narrative:'对手的中卫压到中场，一脚过顶球吊向身后',goal:'对方前锋反越位成功，挑射越过门将落入球门。'}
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
    {narrative:'对手在禁区左侧强行内切，后卫被晃了一下',miss:'这脚射门打在自己队友身上，皮球弹出了边线。'},
    {narrative:'对手抢到第二落点，直接一脚抽射',miss:'皮球擦着立柱外侧偏出，进攻的球员抱头站在原地。'}
  ],
  /* 你已被换下时的进球（此时你是旁观者，视角要退到场边） */
  teamGoalOff:[
    {narrative:'你已经在场边，球队继续压上',goal:'队友在前场再下一城，替补席一片欢腾。'},
    {narrative:'你在场边看着球队打出一次反击',goal:'替补登场的人补射破门，你起身鼓掌。'},
    {narrative:'换人之后球队的攻势反而更猛',goal:'又一次传中，队友头球把比分改写。'}
  ],
  oppGoalOff:[
    {narrative:'你已经离场，只能在场边看着',goal:'对手抓住机会攻入一球，教练在场边皱眉。'},
    {narrative:'换人之后防线明显松了',goal:'对手扳回一城，你在替补席上一言不发。'},
    {narrative:'对手把攻势推到了禁区前沿',goal:'一脚射门穿过人堆，皮球窜进网窝。'}
  ]
};
/* 背景射门未果的条数（相对背景进球）。真实比赛里一次进攻失败的次数
   远多于成功，但游戏节奏不能被无效进攻灌满 —— 定在 2 倍：
   一场 1.5 个背景进球时，大约再插 3 次「起脚没进」。 */
const BG_MISS_RATIO=2;

const SEASON_CYCLES=[8,10,20];                  /* 8 + 10 + 20 = 38 轮（20 队双循环） */

/* ---------- 四档定位与出场规则 ----------
   定位由「教练沟通」在周期开始时确定，玩家可在推荐档位上下调整。
   全部确定性执行，不再掷骰：首发就首发，替补就固定时间上场。 */
const ROLE_PLAN={
  /* from   = 替补登场的分钟（首发为 0）
     subAt  = 计划下场分钟（0 = 只要没触发换人条件就打满）
     界面上给玩家看的「40' 替补 / 75' 首发」就是这两个数 */
  key:    {name:'核心球员', brief:'每场首发，体能见底才下场',
           start:true,  subByFit:FIT_KEY_SUB_PCT, subByRating:0, from:0,  subAt:0},
  starter:{name:'常规先发', brief:'每场首发，75 分钟按计划换下',
           start:true,  subByFit:FIT_LOW_SUB_PCT, subByRating:3, from:0,  subAt:75},
  squad:  {name:'有用一员', brief:'下半场第一个关键节点替补登场',
           start:false, subByFit:0,               subByRating:2, from:45, subAt:0},
  fringe: {name:'边缘球员', brief:'出场机会渺茫，通常坐满替补席',
           start:false, subByFit:0,               subByRating:0, from:0,  subAt:0}
};
const ROLE_ORDER=['fringe','squad','starter','key'];

/* ============================================================
   三、比赛关键事件（五位置版）
   ------------------------------------------------------------
   每个节点先掷「是否关键处理」（精神线决定比例），再抽具体事件。
   need 只引用该位置属性表内的键；line 标记该事件主要吃哪条线：
   · tech 技术：射门/头球/传球/盘带/抢断 —— 稳定产出
   · body 身体：冲刺/对抗/争顶 —— 硬碰硬
   · mind 精神：关键处理/盯人 —— 高光或高罚
   定位球事件由 SETPIECE_TASK 动态注入（主罚手/抢点者各有专属池）。
   ============================================================ */
const MATCH_EVENTS={
  前锋:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你回撤到中场线上，背对球门伸手向队友要球', need:{passing:.4,technique:.6}},
        {line:'tech', txt:'你把球护在脚下，用后背顶住对手，等队友压上来', need:{technique:.45,strength:.3,composure:.25}},
        {line:'mind', txt:'你主动向持球队友靠近，想做一个二过一', need:{offball:.4,technique:.3,decisions:.3}}
      ],
      dribble:[
        {line:'tech', txt:'你背身拿球，用身体扛住贴防的后卫', need:{strength:.5,technique:.3,composure:.2}},
        {line:'tech', txt:'你从中路带球向禁区压过去，防线上的人开始往中间收', need:{technique:.5,pace:.3,decisions:.2}}
      ],
      offball:[
        {line:'body', txt:'你看准后卫身后的空当，突然提速朝前点插上去', need:{pace:.5,offball:.3,jumping:.2}},
        {line:'mind', txt:'你在越位线上反复试探，等队友出球', need:{offball:.5,decisions:.3,flair:.2}},
        {line:'body', txt:'你和对方中卫在禁区里争抢位置', need:{strength:.4,jumping:.35,offball:.25}},
        {line:'mind', txt:'你先往前压了两步，再折身向后点迂回，想把盯防的人甩掉', need:{offball:.5,pace:.3,flair:.2}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'队友把球做给你，你在禁区弧顶调整脚步', need:{finishing:.55,technique:.25,decisions:.2}},
        {line:'mind', kind:'open', txt:'队友一脚直塞打身后，你压着越位线反身插了上去', need:{finishing:.55,offball:.25,decisions:.2}},
        {line:'tech', kind:'header', txt:'传中球划到门前，你抢在后卫之前腾空而起', need:{heading:.55,jumping:.25,offball:.2}},
        {line:'tech', kind:'open', txt:'你在禁区右侧一个很小的角度里挤出了起脚空间', need:{finishing:.55,technique:.25,decisions:.2}},
        {line:'body', kind:'header', txt:'队友从边路传中，你挤到后卫身前', need:{jumping:.4,heading:.3,offball:.3}}
      ],
      keypass:[
        {line:'tech', txt:'你在禁区前沿拿球，队友从身后插上', need:{passing:.4,technique:.6}},
        {line:'mind', txt:'你背身接球，感觉到身后有人在跑', need:{passing:.35,technique:.35,decisions:.3}}
      ],
      duel:[
        {line:'body', txt:'长传吊入禁区，你和中卫同时冲向落点', need:{heading:.4,jumping:.35,strength:.25}},
        {line:'body', txt:'你背身扛住对方的后卫，两个人从前场一路缠到禁区弧顶', need:{strength:.5,jumping:.25,offball:.25}}
      ]
    }
  },
  边锋:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在边线拿球，抬头观察队友的跑位', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'tech', txt:'你和边后卫做撞墙配合，寻求配合推进', need:{passing:.3,technique:.3,teamwork:.4}},
        {line:'mind', txt:'对方边后卫贴上来，你观察他的站位找空当', need:{decisions:.5,dribbling:.3,technique:.2}}
      ],
      dribble:[
        {line:'tech', txt:'你在边路停下来，一对一面对着贴上来的防守球员', need:{dribbling:.5,pace:.3,technique:.2}},
        {line:'tech', txt:'你把球往内侧一拨，想用一个变向过掉面前的防守球员', need:{dribbling:.45,technique:.3,pace:.25}},
        {line:'body', txt:'你沿边线全速冲刺，追防的人紧跟不放', need:{pace:.6,stamina:.25,strength:.15}}
      ],
      offball:[
        {line:'mind', txt:'你内收肋部，把边路空间留给套上的队友', need:{decisions:.4,teamwork:.3,workrate:.3}},
        {line:'body', txt:'队友拿球，你沿边路前插准备接应', need:{pace:.45,stamina:.25,workrate:.3}}
      ],
      defend:[
        {line:'tech', txt:'对方的边后卫一路套上来了，你转身往自己的位置跑', need:{workrate:.45,stamina:.25,composure:.3}},
        {line:'mind', txt:'对手从边路打出反击，你从前面一路回追补到位置', need:{workrate:.4,composure:.35,pace:.25}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'你从边路内切晃开一名防守球员，在禁区前沿把球摆正', need:{finishing:.5,technique:.25,decisions:.25}},
        {line:'mind', kind:'open', txt:'你趟球加速过掉最后一名后卫，面对门将', need:{dribbling:.45,pace:.3,decisions:.25}},
        {line:'tech', kind:'open', txt:'反击中你在远端拿到球，直接起脚', need:{finishing:.55,technique:.25,decisions:.2}}
      ],
      keypass:[
        {line:'tech', txt:'你下底起球，传中找禁区里的队友', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'tech', txt:'你在肋部持球，看到一条通向禁区里的直线', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'mind', txt:'你内切吸引防守，把球分给空当里的队友', need:{dribbling:.3,teamwork:.35,decisions:.35}}
      ],
      duel:[
        {line:'body', txt:'对方后卫贴身防守，你用爆发力强吃', need:{pace:.5,dribbling:.3,strength:.2}}
      ]
    }
  },
  中场:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在中圈附近接球，抬头寻找出球点', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你回撤到两名中卫身前，把出球的责任接过来', need:{passing:.4,technique:.3,teamwork:.3}},
        {line:'body', txt:'对手从背后压上来抢球，你用肩膀把他扛开半步', need:{strength:.45,technique:.35,decisions:.2}},
        {line:'tech', txt:'你把球横向转移，试图调动对方防线', need:{passing:.4,technique:.3,teamwork:.3}}
      ],
      dribble:[
        {line:'tech', txt:'你在中场持球，面前是两名防守球员', need:{dribbling:.4,technique:.3,decisions:.3}},
        {line:'body', txt:'你带球向前，对手从侧后方追上来', need:{strength:.35,dribbling:.35,pace:.3}}
      ],
      offball:[
        {line:'mind', txt:'你横向移动，寻找队友传球的角度', need:{workrate:.4,teamwork:.3,decisions:.3}},
        {line:'body', txt:'队友在边路持球，你朝禁区方向前插', need:{pace:.35,workrate:.35,decisions:.3}},
        {line:'body', txt:'球权刚丢，你从中场转身全速往回追', need:{workrate:.4,stamina:.3,decisions:.3}}
      ],
      defend:[
        {line:'tech', txt:'对方中场带着球往前压，你迎上去把距离收短', need:{tackling:.45,decisions:.3,strength:.25}},
        {line:'mind', txt:'对手断球就打反击，你咬牙从后面追了上去', need:{decisions:.4,workrate:.35,tackling:.25}},
        {line:'body', txt:'第一点被顶出来，你和对手同时冲向中场那个第二落点', need:{strength:.4,workrate:.3,tackling:.3}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'禁区外弹到脚下的球，你调整步点准备起脚', need:{technique:.45,vision:.3,decisions:.25}},
        {line:'tech', kind:'open', txt:'你后插上进入禁区，队友的球正好送到', need:{technique:.45,decisions:.3,workrate:.25}}
      ],
      keypass:[
        {line:'tech', txt:'你在中场把球控住，前方的队友已经开始向前跑', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'mind', txt:'你转身摆脱，抬头看到一条直线上的空当', need:{passing:.35,technique:.35,decisions:.3}},
        {line:'tech', txt:'你在肋部持球，对方的防线正在收缩', need:{passing:.35,technique:.35,teamwork:.3}}
      ],
      tackle:[
        {line:'tech', txt:'对方中场带球突破，你压低重心准备下脚', need:{tackling:.5,decisions:.3,strength:.2}},
        {line:'mind', txt:'对方直塞打身后，你与前锋拼速度', need:{decisions:.4,tackling:.3,strength:.3}}
      ],
      duel:[
        {line:'body', txt:'一个高球落下来，你和对方中场从两边同时冲向同一个落点', need:{strength:.5,stamina:.3,decisions:.2}}
      ]
    }
  },
  边后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在边线拿球，观察前场接应点', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你把球横传给中卫搭档，稳住节奏', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你在边路拿到球，身前有一大片空当可以推进', need:{pace:.5,stamina:.25,decisions:.25}}
      ],
      offball:[
        {line:'body', txt:'边锋内收，你套边前插拉宽阵型', need:{workrate:.4,pace:.35,decisions:.25}},
        {line:'mind', txt:'你回撤接应门将出球，给后场多一个出球点', need:{decisions:.4,technique:.3,composure:.3}}
      ],
      defend:[
        {line:'tech', txt:'对方边锋带着球正面朝你的防区冲过来', need:{tackling:.4,composure:.3,marking:.3}},
        {line:'body', txt:'对手一脚直塞打到身后，你只能转身狂奔回追', need:{pace:.5,positioning:.3,composure:.2}},
        {line:'mind', txt:'对方的边锋放慢脚步准备内切，你抢先横移半步封住线路', need:{composure:.45,positioning:.3,marking:.25}}
      ]
    },
    big:{
      cross:[
        {line:'tech', txt:'你沿边线一路套到对方底线，中路已经有人包抄', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你在前场右侧四十五度角站定，队友在禁区里招手', need:{passing:.45,technique:.3,decisions:.25}}
      ],
      keypass:[
        {line:'tech', txt:'球权转换，你在中场拿球观察前场', need:{passing:.4,technique:.3,decisions:.3}},
        {line:'tech', txt:'你从边路内收到肋部，抬头看到对方防线顶得太高', need:{passing:.4,technique:.3,decisions:.3}}
      ],
      tackle:[
        {line:'body', txt:'对方边锋加速突破，你从侧面下脚', need:{tackling:.5,composure:.3,pace:.2}},
        {line:'body', txt:'对手传中飞向门前，你奋力回追门线', need:{composure:.35,jumping:.3,decisions:.35}}
      ],
      duel:[
        {line:'body', txt:'对方的边锋贴着你站定，摆明了要一对一强吃这边', need:{composure:.35,marking:.35,pace:.3}}
      ]
    }
  },
  后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在后场拿球，对方前锋压了上来', need:{passing:.55,composure:.45}},
        {line:'tech', txt:'你把球往前一推，起脚把球吊向前场那个没人盯的队友', need:{passing:.6,decisions:.4}},
        {line:'mind', txt:'你抬头扫了一眼前场的站位，手里把球来回倒了两下', need:{decisions:.45,passing:.25,composure:.3}}
      ],
      offball:[
        {line:'mind', txt:'你盯着对方前锋的位置，指挥队友前压', need:{marking:.5,composure:.35,decisions:.15}},
        {line:'mind', txt:'对方准备反越位，你在观察他们的站位', need:{positioning:.4,composure:.35,marking:.25}}
      ],
      defend:[
        {line:'body', txt:'对方前锋背身拿球，你贴上去缠住他', need:{marking:.35,composure:.35,strength:.3}},
        {line:'body', txt:'对手一脚直塞从你身边穿过去，你立刻转身往回追', need:{pace:.4,positioning:.3,composure:.3}},
        {line:'tech', txt:'对方中场带着球压过来，正好撞进你的防区', need:{tackling:.4,composure:.3,strength:.3}},
        {line:'body', txt:'对手把球吊到门前，你和对方的前锋挤在同一块地方', need:{marking:.3,jumping:.35,strength:.35}}
      ]
    },
    big:{
      header:[
        {line:'body', kind:'header', txt:'角球开向小禁区，你从后点启动冲向前点', need:{heading:.45,strength:.25,jumping:.3}},
        {line:'body', kind:'header', txt:'任意球吊进禁区，你在人堆里一点点往落点挤', need:{heading:.4,strength:.3,jumping:.3}}
      ],
      tackle:[
        {line:'body', txt:'对方前锋单刀杀入禁区，你从侧面追赶', need:{tackling:.5,composure:.3,pace:.2}},
        {line:'mind', txt:'一个高球飞向禁区，你一边后退一边判断它会落在哪', need:{heading:.35,positioning:.35,strength:.3}},
        {line:'body', txt:'对手在你面前调整步点，你伸腿准备封堵', need:{tackling:.45,composure:.35,aggression:.2}}
      ],
      keypass:[
        {line:'tech', txt:'球权刚换手，你在后场拿到球，先抬头看了看前场', need:{passing:.5,decisions:.5}},
        {line:'tech', txt:'你在后场持球，前面的队友已经开始往前跑了', need:{passing:.4,decisions:.3,marking:.3}}
      ],
      duel:[
        {line:'body', txt:'对方高中锋背身要球，你贴在他身后', need:{marking:.4,composure:.35,strength:.25}},
        {line:'body', txt:'长传过来，你和对方前锋同时冲向落点', need:{jumping:.4,heading:.3,strength:.3}}
      ]
    }
  }
};

/* ---------- 定位球事件池（按 SETPIECE_TASK 注入） ----------
   taker 主罚手：每个定位球在「直接打门」与「传给队友」之间随机选择，
     打门吃 射门+镇定+决断，传球吃 传球+技术+决断
   target 抢点者：有人主罚时获得抢点事件 */
/* ---------- 定位球事件库（独立于运动战，按位置细分） ----------
   taker 主罚手：打门/传球两分支随机（点球必打门）
     · 前锋/边锋：以直接攻门为主（远射/配合任意球），点球概率高
     · 中场：传球组织与攻门均衡（战术任意球）
     · 后卫/边后卫：参与少，多为角球/远距离任意球传球
   target 抢点者：
     · 前锋：抢门前落点（前点甩头/后点包抄）
     · 中场：抢点也在禁区弧顶捡二点球
     · 后卫/边后卫：中卫式高点争顶（力量+头球+弹跳） */
const SETPIECE_EVENTS={
  taker:{
    big:{
      setpiece:[
        /* 点球：全位置通用 */
        {line:'tech', kind:'penalty', shoot:true, txt:'哨声响了，你把球抱在怀里，一步步走向十二码点', need:{finishing:.5,technique:.3,decisions:.2}},
        /* 直接攻门 */
        {line:'tech', kind:'fk', shoot:true, txt:'禁区前沿拿到任意球，你把球摆好，退后两步看着人墙', need:{finishing:.35,technique:.4,decisions:.25}},
        {line:'tech', kind:'fk', shoot:true, txt:'对方的人墙已经站定，你退开三步，眼睛盯着球门上角', need:{technique:.5,finishing:.3,decisions:.2}},
        /* 传球组织 */
        {line:'tech', kind:'fkpass', pass:true, txt:'任意球的角度适合传中，你抬手示意队友往前点跑', need:{passing:.4,technique:.35,decisions:.25}},
        {line:'tech', kind:'corner', pass:true, txt:'这个角球由你来开，你抱起球走到角旗边，扫了一眼禁区', need:{passing:.4,technique:.35,decisions:.25}},
        {line:'tech', kind:'corner', pass:true, txt:'战术角球：你短传给队友，重新组织进攻', need:{passing:.35,technique:.3,decisions:.35}}
      ]
    }
  },
  target:{
    big:{
      setpieceHeader:[
        {line:'body', kind:'header', txt:'角球从角旗划出来，你从禁区外加速冲向前点', need:{heading:.4,strength:.3,jumping:.3}},
        {line:'body', kind:'header', txt:'任意球吊向小禁区，你在人堆里挪着脚步找落点', need:{heading:.4,strength:.3,jumping:.3}},
        {line:'body', kind:'header', txt:'传球飞向后点，你看了一眼就朝那个方向冲过去', need:{heading:.35,offball:.3,decisions:.35}},
        {line:'body', kind:'header', txt:'禁区里一片混战，球在脚下乱弹，你在小禁区边缘先碰到它', need:{strength:.35,offball:.3,heading:.35}}
      ]
    }
  }
};
/* 主罚分支判定：shoot 类事件先过这里决定打门还是传球 */
function setpieceShootOrPass(){
  return rnd()<0.5 ? 'shoot' : 'pass';
}

/* 防守综合能力（用于计算对手期望进球），按位置取可用属性 */
const POS_DEF_NEED={
  前锋:{strength:.4,pace:.35,offball:.25},
  边锋:{pace:.35,stamina:.35,decisions:.3},
  中场:{tackling:.4,decisions:.3,stamina:.3},
  边后卫:{tackling:.35,pace:.3,marking:.35},
  后卫:{tackling:.35,marking:.35,strength:.3}
};

/* ---------- 评分系统：按位置差异化的加减分 ----------
   事件类型与 MATCH_EVENTS 对齐；tackle 由 defend/tackle/setpieceHeader 共用。

   v1133 重构：原表「进球 +0.50、助攻 +0.36」的杠杆太低，而每场有 10 个
   关键点、其中 3~4 个是射门以外的噪声事件（跑位/传球/盘带，增量 ±0.06~0.12，
   正负几乎对冲）。结果是整条评分曲线被压在 6.3~6.9 的窄带里：
   实测 27 球赛季场均只有 6.69，帽子戏法也只有 8.7 —— 与真实转播评分
   （27 球前锋 ≈ 7.3~7.6，帽子戏法 ≈ 9.5+）完全脱钩。

   改法遵循「少量高杠杆事件决定评分」的真实逻辑：
   · 进球上调 44%（.50→.72）：一场一球约 +1.0~1.2 分的转播观感
   · 助攻上调 39%（.36→.50）、关键传球 .12→.18：组织者也有话语权
   · 浪费绝佳机会加重（-.24→-.30）：真实评分里 miss big 是真扣分的
   · 失误加重（-.08~-.10 → -.11~-.14）：丢球权要疼
   · 低杠杆跑位/接应下调（.07→.045）：它们不该稀释进球的分量
   · 去掉终场统一 -0.18 压分（那是当年为了压住噪声的补丁，
     现在噪声已经收窄，再压只会把上限压死） */
const RATING_RULES={
  前锋:{
    start:6.4, min:4.2,
    shot:{goal:.72, created:.16, missBig:-.30, bad:-.13},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.50, created:.18, bad:0},
    dribble:{good:.10, bad:-.14},
    pass:{assist:.44, good:.05, bad:-.12},
    duel:{good:.08, bad:-.12},
    missBigChance:.20
  },
  边锋:{
    start:6.4, min:4.2,
    shot:{goal:.70, created:.16, missBig:-.28, bad:-.13},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.52, created:.20, bad:0},
    dribble:{good:.12, bad:-.14},
    pass:{assist:.46, good:.05, bad:-.12},
    defend:{block:.20, good:.06, bad:-.16, concede:-.28},
    duel:{good:.08, bad:-.12},
    missBigChance:.20
  },
  中场:{
    start:6.5, min:4.2,
    shot:{goal:.72, created:.16, missBig:-.28, bad:-.14},
    offball:{good:.045, bad:-.05},
    keypass:{assist:.50, created:.20, bad:0},
    dribble:{good:.09, bad:-.13},
    pass:{assist:.42, good:.05, bad:-.11},
    tackle:{block:.30, good:.08, bad:-.18, concede:-.28},
    defend:{block:.26, good:.08, bad:-.15, concede:-.28},
    duel:{good:.07, bad:-.13},
    missBigChance:.20
  },
  边后卫:{
    start:6.3, min:4.2,
    cross:{assist:.50, created:.20, bad:-.13},
    offball:{good:.04, bad:-.05},
    keypass:{assist:.46, created:.16, bad:-.09},
    pass:{assist:.40, good:.04, bad:-.14},
    tackle:{block:.32, good:.08, bad:-.20, concede:-.30},
    defend:{block:.25, good:.06, bad:-.18, concede:-.30},
    duel:{good:.09, bad:-.16},
    missBigChance:.15
  },
  后卫:{
    start:6.3, min:4.2,
    header:{goal:.74, created:.16, missBig:-.24, bad:-.14},
    offball:{good:.04, bad:-.05},
    keypass:{assist:.46, created:.16, bad:-.09},
    pass:{assist:.40, good:.04, bad:-.14},
    tackle:{block:.34, good:.08, bad:-.20, concede:-.32},
    defend:{block:.27, good:.06, bad:-.20, concede:-.32},
    duel:{good:.10, bad:-.17},
    missBigChance:.15
  }
};

/* 赛果一次性修正（按净胜球）：小胜 +0.2 / 大胜(≥3) +0.5 / 同理负向 */
function resultRatingAdj(my,opp){
  const d=my-opp;
  if(d===0) return 0;
  const mag=Math.abs(d)>=3?0.5:0.2;
  return d>0?mag:-mag;
}

/* ---------- 非关键点文案 ---------- */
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
  '雨点落在球场上，皮球的滚动速度快了一点。'
];

/* ---------- 训练过场文案 ---------- */
const TRAIN_CINE_TEXTS={
  body_basic:['力量房基础训练','慢跑与拉伸储备','核心稳定练习'],
  body_focus:['折返跑与冲刺练习','对抗与卡位训练','弹跳与争顶专项'],
  body_intense:['极限体能冲刺','负重爆发力训练','高强度对抗模拟'],
  tech_basic:['传接球基本功','射门脚法打磨','控球与处理球'],
  tech_focus:['定位球专项演练','终结冷静度训练','长传与直塞精度'],
  tech_intense:['极限射门演练','一对一技术突破','任意球反复打磨'],
  mind_basic:['录像分析与阅读比赛','站位与跑动路线讲解','决策反应训练'],
  mind_focus:['关键球处理模拟','高压情境决策','无球跑动时机'],
  mind_intense:['点球心理抗压','最后时刻决策演练','全场比赛阅读']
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
  {id:'legend', name:'传奇退役', desc:'超过 5 个赛季获得 S 级评价'}
];
