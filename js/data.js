/* ============================================================
   足球人生 · 静态配置
   ------------------------------------------------------------
   这里只放“可调数值 / 名称 / 文案 / 概率表 / 成就表”。
   修改平衡性时优先改这个文件，不要动引擎逻辑。
   ============================================================ */
'use strict';

/* ============================================================
   一、属性体系：三条线，每条线最多 4 项
   ------------------------------------------------------------
   三线分工（这是整套数值的地基，改之前先读这里）：
   · 身体 = 能踢多久 + 硬碰硬的成功率
           耐力 → 体能总量（决定出场时长）；速度/力量/弹跳 → 跑动、对抗、争顶类判定
   · 技术 = 所有事件的成功率（含非关键节点）；定位球几乎只看这条线
   · 精神 = 关键事件的比例（越强越容易在高光时刻被球找到）+ 关键事件的成败
   ============================================================ */
const POSITIONS=['门将','后卫','中场','前锋'];

/* 位置属性表：每个位置 10 项，从三线里各取一部分（门将有专属技术线） */
const ATTRS_BY_POS={
  前锋:['finishing','offball','technique','composure','pace','strength','jumping','passing','setpiece','vision','stamina'],
  中场:['passing','vision','technique','decisions','setpiece','offball','stamina','strength','finishing','pace'],
  后卫:['passing','decisions','strength','jumping','pace','stamina','technique','offball','composure','setpiece'],
  门将:['reflexes','handling','aerial','kicking','positioning','decisions','command','composure','stamina','strength']
};
/* 全属性并集（仅作兜底遍历用，具体逻辑一律以 ATTRS_BY_POS 为准） */
const ATTRS=Array.from(new Set([].concat.apply([],Object.values(ATTRS_BY_POS))));

const ATTR_LABEL={
  pace:'速度', stamina:'耐力', strength:'力量', jumping:'弹跳',
  finishing:'射门', passing:'传球', technique:'技术', setpiece:'定位球',
  vision:'视野', decisions:'决断', composure:'冷静', offball:'无球跑动',
  reflexes:'扑救', handling:'手控', aerial:'制空', kicking:'开球',
  positioning:'选位', command:'指挥'
};

/* 属性 → 三条线（训练方向、成长与判定都靠这张表） */
const ATTR_DOMAIN={
  pace:'body', stamina:'body', strength:'body', jumping:'body',
  finishing:'tech', passing:'tech', technique:'tech', setpiece:'tech',
  vision:'mind', decisions:'mind', composure:'mind', offball:'mind',
  reflexes:'tech', handling:'tech', aerial:'tech', kicking:'tech',
  positioning:'mind', command:'mind'
};

/* 属性面板分组：按位置分列三线（顺序固定：技术 / 精神 / 身体） */
const ATTR_GROUPS_BY_POS={
  前锋:[
    {name:'技术', line:'tech', keys:['finishing','technique','passing','setpiece']},
    {name:'精神', line:'mind', keys:['offball','composure','vision']},
    {name:'身体', line:'body', keys:['pace','strength','jumping','stamina']}
  ],
  中场:[
    {name:'技术', line:'tech', keys:['passing','technique','setpiece','finishing']},
    {name:'精神', line:'mind', keys:['vision','decisions','offball']},
    {name:'身体', line:'body', keys:['stamina','strength','pace']}
  ],
  后卫:[
    {name:'技术', line:'tech', keys:['passing','technique','setpiece']},
    {name:'精神', line:'mind', keys:['decisions','offball','composure']},
    {name:'身体', line:'body', keys:['strength','jumping','pace','stamina']}
  ],
  门将:[
    {name:'技术', line:'tech', keys:['reflexes','handling','aerial','kicking']},
    {name:'精神', line:'mind', keys:['positioning','decisions','command','composure']},
    {name:'身体', line:'body', keys:['stamina','strength']}
  ]
};

/* ---------- CA 权重（每行合计 1.0，覆盖该位置全部属性） ----------
   CA 是「虚量」：全 20 才 300，实际天花板远低于此（见 CA_CEIL）。 */
const ATTR_WEIGHTS={
  前锋:{finishing:.19,offball:.12,technique:.11,composure:.10,pace:.10,strength:.08,jumping:.06,passing:.07,setpiece:.05,vision:.05,stamina:.07},
  中场:{passing:.18,vision:.13,technique:.13,decisions:.12,setpiece:.08,offball:.09,stamina:.08,strength:.06,finishing:.07,pace:.06},
  后卫:{passing:.10,decisions:.14,strength:.15,jumping:.12,pace:.11,stamina:.08,technique:.09,offball:.10,composure:.06,setpiece:.05},
  门将:{reflexes:.22,handling:.16,aerial:.12,kicking:.06,positioning:.12,decisions:.10,command:.08,composure:.07,stamina:.04,strength:.03}
};

/* 每个位置的核心属性（高龄衰减优先保护，也是「强化训练」的默认目标） */
const POS_CORE_ATTR={前锋:'finishing',中场:'passing',后卫:'strength',门将:'reflexes'};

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
const CA_CEIL=240;

/* 属性相对联赛均值的画像系数（跑动类略高、定位球略低） */
const ATTR_NORM={
  finishing:0.96, passing:1.0, technique:1.0, setpiece:0.92,
  pace:1.05, stamina:1.05, strength:1.0, jumping:1.0,
  vision:0.98, decisions:1.0, composure:1.0, offball:0.98,
  reflexes:1.0, handling:1.0, aerial:1.0, kicking:0.95,
  positioning:1.0, command:1.0
};

const FIRST_NAMES=['小','阿','李','王','张','刘','陈','杨','赵','黄','周','吴','徐','孙','马','朱','林','郭','何','高'];
const GIVEN_NAMES=['磊','强','军','伟','勇','杰','峰','涛','斌','超','辉','鹏','宇','晨','阳','风','龙','翔','轩','泽','俊','凯','浩','子墨','天翼','明轩','博文','思远','志豪','嘉禾'];

/* ---------- 位置选择（中轴线英文缩写） ---------- */
const POS_SHORT={前锋:'FW',中场:'MF',后卫:'DF',门将:'GK'};

/* ---------- 角色创建：出身背景 ---------- */
const ORIGIN_OPTIONS=[
  {id:'youth', name:'青训球员', tag:'租借', tier:4,
   desc:'18 岁，第 2 级球队青训，首季<b>租借到第 4 级</b>打主力。有母队平台，也有 5 年窗口。'},
  {id:'genius', name:'天才球员', tag:'潜力', tier:5,
   desc:'16 岁，第 5 级弱旅的<b>核心</b>，4★。起点最低，但 8 年窗口——打出来就被挖走。'},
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
   每升 1 级所需经验 = base × XP_GROWTH^(等级-1)。
   1.45 是「18~23 岁快速成长、24 岁后趋缓」的基准；配合属性上限（PA）形成
   「练到头只能重分配」的后期形态，与 FM 一致。 */
const XP_GROWTH=1.36;
/* 全局经验刻度：只影响「升一级要攒多少」，不改曲线形状。
   0.20 的直觉：18~23 岁练一条线大约 5 季练到该线上限（15~16），
   24 岁之后基本练不动，只能靠强化训练做重分配。 */
const XP_SCALE=0.75;
const ATTR_XP_BASE={
  finishing:20, technique:16, passing:15, setpiece:18,
  pace:19, stamina:14, strength:17, jumping:18,
  vision:19, decisions:19, composure:21, offball:18,
  reflexes:18, handling:17, aerial:18, kicking:15,
  positioning:19, command:20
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
  {id:'tech', name:'技术', desc:'射门 / 传球 / 技术 / 定位球'},
  {id:'mind', name:'精神', desc:'视野 / 决断 / 冷静 / 无球跑动'}
];
/* plus = 面板上显示的「+」个数（越高越集中） */
const TRAIN_NATURES=[
  {id:'basic',   name:'均衡', cost:1, xp:1.00, picks:4, plus:1},
  {id:'focus',   name:'专项', cost:4, xp:1.90, picks:2, plus:2},
  {id:'intense', name:'专精', cost:9, xp:3.60, picks:1, plus:4}
];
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
const TRAIN_DAY_XP=5;                        /* 单日训练经验基准系数 */
const DAY_XP_GAIN=[1,1.25,1.5,1.8,2.15,2.55,3.0]; /* 第 n 天的收益倍率（递增） */
const FOCUS_BOOST=1.8;                          /* 重点属性额外权重 */
const TRAIN_COST_MUL=1;                         /* 训练消耗全局倍率 */

/* ---------- 体能（总量制） ----------
   · 容量 = FIT_CAP_PER_STAMINA × 耐力（耐力 10 → 100 点）
   · 满场消耗 = 联赛固定点数（与耐力无关）：中乙 35 / 中甲 50 / 中超 65
     → 基准耐力（中乙7 / 中甲10 / 中超13）打满正好剩 50%
   · 恢复按「容量的百分比」：休息日 11%/天，训练日基础 9%/天，
     再扣掉当日训练消耗（模块 cost% + 第 d 天额外 1.2%×d）
   · 3 练 3 休（默认）：9×3 − 1.2×6 + 11×3 = 52.8% ≈ 一场消耗 → 刚好回满
   体能只决定「还能踢多久」，不再影响发挥（发挥只由属性决定）。 */
const FIT_CAP_PER_STAMINA=10;
const FIT_MATCH_COST_PT={1:65, 2:50, 3:35};     /* 中超/中甲/中乙 满场消耗点数 */
const FIT_RECOVER_REST=11;                      /* 休息日恢复（容量%） */
const FIT_RECOVER_TRAIN=9;                      /* 训练日基础恢复（容量%） */
const FIT_TRAIN_DAY_EXTRA=1.2;                  /* 第 d 个训练日的额外消耗（容量% × d） */
const FIT_LOW_SUB_PCT=50;                       /* 常规先发：体能跌破此值即被换下 */
const FIT_KEY_SUB_PCT=30;                       /* 关键球员：跌破此值才被换下 */

/* ---------- 比赛通用成长 ----------
   参赛即获得全属性成长，按评分与出场时间缩放，乘学习倍率与年龄系数。
   高级别联赛的比赛成长更多（learnMul 与联赛均值挂钩）。 */
const MATCH_GROWTH_BASE=2.5;
const MATCH_RATING_BASE=6.0;

/* ---------- 教练沟通：赛季分三个周期 ---------- */
/* 每个半场的关键点数量：级别越高，比赛越"有戏"。
   低级别联赛传球失误多、节奏碎，值得播的高光自然更少。 */
const KEY_NODES_BY_TIER={1:6, 2:5, 3:5, 4:4, 5:3};

const SEASON_CYCLES=[8,10,16];                  /* 8 + 10 + 16 = 34 轮 */

/* ---------- 四档定位与出场规则 ----------
   定位由「教练沟通」在周期开始时确定，玩家可在推荐档位上下调整。
   全部确定性执行，不再掷骰：首发就首发，替补就固定时间上场。 */
const ROLE_PLAN={
  /* from   = 替补登场的分钟（首发为 0）
     subAt  = 计划下场分钟（0 = 只要没触发换人条件就打满）
     界面上给玩家看的「40' 替补 / 75' 首发」就是这两个数 */
  key:    {name:'关键球员', brief:'每场首发，体能见底才下场',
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
   三、比赛关键事件
   ------------------------------------------------------------
   每个节点先掷「是否关键处理」（精神线决定比例），再抽具体事件。
   need 只引用该位置属性表内的键；line 标记该事件主要吃哪条线：
   · tech 技术：射门/传球/盘带/定位球 —— 稳定产出
   · body 身体：冲刺/对抗/争顶 —— 硬碰硬
   · mind 精神：关键处理 —— 高光或高罚
   ============================================================ */
const MATCH_EVENTS={
  前锋:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你回撤到中场接应，背身要球', need:{passing:.5,technique:.3,offball:.2}},
        {line:'tech', txt:'你在边路拿球，抬头观察队友的跑位', need:{passing:.6,vision:.4}},
        {line:'mind', txt:'你主动向持球队友靠近，想做一个二过一', need:{offball:.5,passing:.3,vision:.2}},
        {line:'tech', txt:'你把球护在脚下，等队友压上', need:{technique:.45,strength:.3,composure:.25}}
      ],
      dribble:[
        {line:'tech', txt:'你在边路一对一面对防守球员', need:{technique:.45,pace:.35,composure:.2}},
        {line:'body', txt:'你背身拿球，用身体扛住贴防的后卫', need:{strength:.5,technique:.3,composure:.2}},
        {line:'tech', txt:'你从中路带球向禁区方向推进', need:{technique:.5,offball:.3,pace:.2}}
      ],
      offball:[
        {line:'body', txt:'你突然提速，向前点空当插去', need:{pace:.5,offball:.3,jumping:.2}},
        {line:'mind', txt:'你在越位线上反复试探，等队友出球', need:{offball:.6,vision:.2,composure:.2}},
        {line:'body', txt:'你和对方中卫在禁区里争抢位置', need:{strength:.4,jumping:.35,offball:.25}},
        {line:'mind', txt:'你向后点迂回，试图甩开盯防', need:{offball:.55,vision:.25,technique:.2}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'队友把球做给你，你在禁区弧顶调整脚步', need:{finishing:.5,technique:.3,composure:.2}},
        {line:'mind', kind:'open', txt:'你反越位成功，身前只剩门将', need:{finishing:.4,offball:.3,composure:.3}},
        {line:'body', kind:'header', txt:'角球开出，你在前点起跳', need:{jumping:.4,strength:.3,offball:.3}},
        {line:'tech', kind:'open', txt:'你在小角度获得起脚空间', need:{finishing:.45,technique:.35,composure:.2}},
        {line:'body', kind:'header', txt:'队友从边路传中，你挤到后卫身前', need:{jumping:.45,strength:.3,offball:.25}}
      ],
      setpiece:[
        {line:'tech', kind:'penalty', txt:'哨响，你抱起球走向十二码点', need:{setpiece:.45,composure:.45,finishing:.1}},
        {line:'tech', kind:'fk', txt:'你在禁区前沿摆好球，退后几步', need:{setpiece:.5,technique:.3,composure:.2}}
      ],
      keypass:[
        {line:'tech', txt:'你在禁区前沿拿球，队友从身后插上', need:{passing:.5,vision:.35,technique:.15}},
        {line:'mind', txt:'你背身接球，感觉到身后有人在跑', need:{passing:.35,vision:.35,offball:.3}},
        {line:'tech', txt:'你拉到边路，禁区里有两个队友在等球', need:{passing:.45,technique:.25,vision:.2}}
      ],
      duel:[
        {line:'body', txt:'长传吊入禁区，你和中卫同时起跳', need:{strength:.45,jumping:.35,composure:.2}},
        {line:'body', txt:'你在前场和对方后卫贴身缠斗', need:{strength:.5,jumping:.25,offball:.25}}
      ]
    }
  },
  中场:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在中圈附近接球，抬头寻找出球点', need:{passing:.6,decisions:.4}},
        {line:'tech', txt:'你回撤到后卫身前要球组织', need:{passing:.5,vision:.3,technique:.2}},
        {line:'body', txt:'你护住皮球，扛开逼抢的对手', need:{strength:.45,technique:.3,passing:.25}},
        {line:'tech', txt:'你把球横向转移，试图调动对方防线', need:{passing:.55,vision:.45}}
      ],
      dribble:[
        {line:'tech', txt:'你在中场持球，面前是两名防守球员', need:{technique:.45,pace:.3,decisions:.25}},
        {line:'body', txt:'你带球向前，对手从侧后方追上来', need:{strength:.4,technique:.35,pace:.25}},
        {line:'tech', txt:'你试图从边路带球推进', need:{technique:.5,pace:.3,offball:.2}}
      ],
      offball:[
        {line:'mind', txt:'你横向移动，寻找队友传球的角度', need:{offball:.45,vision:.3,decisions:.25}},
        {line:'body', txt:'队友在边路持球，你朝禁区方向前插', need:{stamina:.4,pace:.35,offball:.25}},
        {line:'mind', txt:'对方开始逼抢，你在中场寻找接应点', need:{offball:.5,decisions:.35,vision:.15}},
        {line:'body', txt:'攻防转换，你从中场全速回追', need:{stamina:.45,pace:.3,decisions:.25}}
      ],
      defend:[
        {line:'body', txt:'对手带球冲向你这一侧', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'tech', txt:'你贴上去干扰对方的出球', need:{technique:.4,strength:.3,decisions:.3}},
        {line:'mind', txt:'对方打出反击，你被拖进了身后的空当', need:{decisions:.55,offball:.3,vision:.15}},
        {line:'body', txt:'你在中场和对手争抢第二落点', need:{strength:.45,stamina:.3,decisions:.25}}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'禁区外弹到脚下的球，你抡起了右脚', need:{finishing:.5,technique:.3,decisions:.2}},
        {line:'tech', kind:'open', txt:'你后插上进入禁区，队友的球正好送到', need:{finishing:.45,offball:.3,decisions:.25}},
        {line:'body', kind:'header', txt:'角球混战，你在禁区中央争抢落点', need:{strength:.5,offball:.3,decisions:.2}}
      ],
      setpiece:[
        {line:'tech', kind:'penalty', txt:'球队获得点球，你把球抱在手里', need:{setpiece:.55,decisions:.3,technique:.15}},
        {line:'tech', kind:'fk', txt:'前场任意球，你站在球前丈量距离', need:{setpiece:.5,passing:.3,vision:.2}}
      ],
      keypass:[
        {line:'tech', txt:'你在中场拿球，前面有队友在跑', need:{passing:.55,vision:.3,decisions:.15}},
        {line:'mind', txt:'你转身摆脱，抬头看到一条直线上的空当', need:{passing:.45,technique:.3,vision:.25}},
        {line:'tech', txt:'你在肋部持球，对方的防线正在收缩', need:{passing:.5,vision:.35,technique:.15}}
      ],
      duel:[
        {line:'body', txt:'你和对方中场同时冲向落点', need:{strength:.5,stamina:.3,decisions:.2}}
      ]
    }
  },
  后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在后场拿球，对方前锋压了上来', need:{passing:.45,composure:.3,technique:.25}},
        {line:'tech', txt:'你把球横传给身边的搭档', need:{passing:.6,composure:.4}},
        {line:'tech', txt:'你起脚长传，寻找前场的队友', need:{passing:.5,technique:.3,composure:.2}}
      ],
      defend:[
        {line:'body', txt:'对方边锋带球向你冲来', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'body', txt:'对手打出直塞，你转身回追', need:{pace:.45,stamina:.3,decisions:.25}},
        {line:'tech', txt:'对方中场带球进入你的防区', need:{technique:.4,decisions:.3,strength:.3}},
        {line:'mind', txt:'对方边锋加速内切，你被迫转身追防', need:{decisions:.5,offball:.3,composure:.2}},
        {line:'body', txt:'对手传中，你和前锋在门前争抢', need:{jumping:.4,strength:.35,decisions:.25}}
      ],
      offball:[
        {line:'mind', txt:'你盯着对方前锋的位置，指挥队友前压', need:{decisions:.5,offball:.4,composure:.1}},
        {line:'body', txt:'球队压上进攻，你带球过了中线', need:{stamina:.4,pace:.35,decisions:.25}},
        {line:'mind', txt:'对方准备反越位，你在观察他们的站位', need:{decisions:.45,offball:.35,composure:.2}}
      ]
    },
    big:{
      setpiece:[
        {line:'body', kind:'header', txt:'角球开出，你从前点起跳', need:{jumping:.55,strength:.3,composure:.15}},
        {line:'tech', kind:'penalty', txt:'球队获得点球，你抱着球走向十二码点', need:{setpiece:.4,composure:.4,jumping:.2}},
        {line:'body', kind:'header', txt:'任意球吊入禁区，你挤到后点', need:{jumping:.5,strength:.3,composure:.2}}
      ],
      tackle:[
        {line:'body', txt:'对方前锋单刀杀入禁区，你从侧面追上', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'mind', txt:'高球落向禁区，你判断着落点', need:{jumping:.4,decisions:.3,strength:.3}},
        {line:'body', txt:'对手在你面前起脚，你伸腿去封堵', need:{strength:.45,decisions:.3,composure:.25}}
      ],
      keypass:[
        {line:'tech', txt:'你断下球，抬头寻找前场的空当', need:{passing:.5,technique:.3,offball:.2}},
        {line:'tech', txt:'你在后场持球，队友开始向前跑', need:{passing:.45,decisions:.3,technique:.25}}
      ],
      duel:[
        {line:'body', txt:'对方高中锋背身要球，你贴在他身后', need:{strength:.5,jumping:.3,composure:.2}},
        {line:'body', txt:'长传过来，你和对方前锋同时起跳', need:{jumping:.45,strength:.35,decisions:.2}}
      ]
    }
  },
  门将:{
    ordinary:{
      pass:[
        {line:'tech', txt:'后卫把球回做给你，对方前锋正在压上', need:{kicking:.6,decisions:.25,positioning:.15}},
        {line:'tech', txt:'你抱着球走到禁区边缘，准备发动进攻', need:{kicking:.5,decisions:.3,positioning:.2}},
        {line:'tech', txt:'你开出球门球，落点在前场边路', need:{kicking:.65,decisions:.35}}
      ],
      claim:[
        {line:'body', txt:'对方传中，皮球飞向小禁区', need:{aerial:.45,strength:.3,handling:.25}},
        {line:'mind', txt:'对方开出角球，人群密集', need:{positioning:.4,decisions:.35,aerial:.25}},
        {line:'body', txt:'一个高球落到你和前锋之间', need:{aerial:.5,strength:.3,decisions:.2}}
      ]
    },
    big:{
      save:[
        {line:'tech', txt:'对手在禁区外突然起脚', need:{reflexes:.45,positioning:.3,handling:.25}},
        {line:'tech', txt:'对方近距离头球攻门', need:{reflexes:.5,handling:.3,composure:.2}},
        {line:'body', txt:'对方前锋单刀杀入禁区', need:{aerial:.4,decisions:.3,strength:.3}},
        {line:'mind', txt:'裁判指向十二码点，对手抱着球走过来', need:{reflexes:.35,positioning:.3,composure:.35}},
        {line:'tech', txt:'对方在禁区里的补射直奔近角', need:{reflexes:.5,handling:.25,decisions:.25}}
      ],
      command:[
        {line:'mind', txt:'对方角球攻势，禁区里一片混乱', need:{command:.45,positioning:.35,decisions:.2}},
        {line:'mind', txt:'防线整体前压，你需要决定站位', need:{command:.4,positioning:.3,composure:.3}}
      ]
    }
  }
};

/* 防守综合能力（用于计算对手期望进球），按位置取可用属性 */
const POS_DEF_NEED={
  前锋:{strength:.4,pace:.35,offball:.25},
  中场:{decisions:.4,strength:.3,stamina:.3},
  后卫:{strength:.4,decisions:.3,jumping:.3},
  门将:{reflexes:.4,positioning:.35,decisions:.25}
};

/* ---------- 评分系统：按位置差异化的加减分 ---------- */
const RATING_RULES={
  前锋:{
    start:6.4, min:4.5,
    shot:{goal:.50, created:.10, missBig:-.24, bad:-.08},
    offball:{good:.07, bad:-.06},
    keypass:{assist:.36, created:.12, bad:0},
    dribble:{good:.10, bad:-.12},
    pass:{assist:.32, good:.08, bad:-.10},
    duel:{good:.08, bad:-.10},
    missBigChance:.20
  },
  中场:{
    start:6.5, min:4.5,
    shot:{goal:.50, created:.10, missBig:-.22, bad:-.10},
    offball:{good:.06, bad:-.05},
    keypass:{assist:.35, created:.12, bad:0},
    dribble:{good:.09, bad:-.10},
    pass:{assist:.30, good:.06, bad:-.09},
    defend:{block:.25, good:.08, bad:-.12, concede:-.25},
    duel:{good:.07, bad:-.10},
    missBigChance:.20
  },
  后卫:{
    start:6.3, min:4.5,
    setpiece:{goal:.55, created:.10, missBig:-.15, bad:-.08},
    offball:{good:.05, bad:-.06},
    keypass:{assist:.35, created:.10, bad:-.06},
    pass:{assist:.30, good:.05, bad:-.12},
    defend:{block:.22, good:.06, bad:-.18, concede:-.30},
    tackle:{block:.28, good:.08, bad:-.20, concede:-.30},
    duel:{good:.09, bad:-.15},
    missBigChance:.15
  },
  门将:{
    start:6.3, min:4.5,
    save:{save:.18, good:.05, bad:-.18, concede:-.30},
    claim:{save:.10, good:.06, bad:-.20, concede:-.25},
    pass:{good:.04, bad:-.10},
    command:{good:.06, bad:-.08}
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
  {id:'top_tier_champ', name:'顶级联赛冠军', desc:'赢得中超冠军'},
  {id:'promoted', name:'升级功臣', desc:'随队升级'},
  {id:'motm_10', name:'全场最佳', desc:'单场评分 8.5+'},
  {id:'rating_9', name:'满分表现', desc:'单场评分 9.0+'},
  {id:'season_20', name:'赛季20球', desc:'单赛季打进20球'},
  {id:'season_30', name:'金靴级', desc:'单赛季打进30球'},
  {id:'star4', name:'队内核心', desc:'综合评级达到 4★'},
  {id:'star5', name:'家喻户晓', desc:'综合评级达到 5★ 且效力中超'},
  {id:'big_club', name:'豪门之路', desc:'效力中超球队'},
  {id:'career_100', name:'百场先生', desc:'职业生涯出场100场'},
  {id:'career_50', name:'球王附体', desc:'职业生涯 100 球 + 100 助攻'},
  {id:'legend', name:'传奇退役', desc:'超过 5 个赛季获得 S 级评价'}
];
