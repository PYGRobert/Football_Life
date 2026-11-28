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
const CLUB_TIERS=[
  {name:'中超', tier:1, clubs:['沪上申城','广州塔城','京师御林','川蜀雄鹰','齐鲁泰山','江东风流','南粤虎门','渝州山城']},
  {name:'中甲', tier:2, clubs:['滨海快艇','中原铁军','滇池雪豹','塞北狼群','湘江浪潮','陇右飞骑','闽海蛟龙','桂岭百色']},
  {name:'中乙', tier:3, clubs:['漠河极光','琼崖椰风','河西走廊','天山雪莲','雁北飞燕','赣水红枫','黔中梯田','青海湖畔']}
];

const LEAGUE_QUALITY={
  1:{name:'中超', mean:200, sd:25, lo:110, hi:290},
  2:{name:'中甲', mean:165, sd:25, lo:80,  hi:250},
  3:{name:'中乙', mean:130, sd:25, lo:50,  hi:210}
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
  {id:'youth', name:'青训球员', tier:2,
   desc:'俱乐部青训出品，三条线分配平均，当前处于中甲（约 2★）。<br>训练体系完整、成长稳健，但队内竞争激烈，<b>需要耐心争取上场时间</b>。'},
  {id:'genius', name:'天才球员', tier:2,
   desc:'天赋异禀但偏科严重，某一条线明显突出，处于中甲（约 1.5★）。<br>你可以依赖长板<b>走捷径</b>快速立足，但短板会成为长期隐患。'},
  {id:'hometown', name:'家乡球员', tier:3,
   desc:'从业余联赛一步一步踢上来的本地人，属性随机，处于中乙（约 3★）。<br><b>定位常规先发</b>，初始赛季比赛机会更多，前期体验更顺。'}
];

/* ---------- 角色创建：个人特点（让某条线起点更高） ---------- */
const TRAIT_OPTIONS=[
  {id:'tech', name:'技术优秀', line:'tech',
   desc:'脚下功夫细腻，技术线的四项（射门/传球/技术/定位球）初始数值更高。'},
  {id:'body', name:'身体天赋高', line:'body',
   desc:'天生运动能力出众，身体线的四项（速度/耐力/力量/弹跳）初始数值更高。'},
  {id:'mind', name:'精神属性强', line:'mind',
   desc:'头脑冷静、阅读比赛能力强，精神线的四项（视野/决断/冷静/无球跑动）初始数值更高。'}
];

/* ---------- 经验曲线（界面不显示经验数字） ----------
   每升 1 级所需经验 = base × XP_GROWTH^(等级-1)。
   1.45 是「18~23 岁快速成长、24 岁后趋缓」的基准；配合属性上限（PA）形成
   「练到头只能重分配」的后期形态，与 FM 一致。 */
const XP_GROWTH=1.45;
/* 全局经验刻度：只影响「升一级要攒多少」，不改曲线形状。
   0.20 的直觉：18~23 岁练一条线大约 5 季练到该线上限（15~16），
   24 岁之后基本练不动，只能靠强化训练做重分配。 */
const XP_SCALE=0.55;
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
  {id:'focus',   name:'专项', cost:3, xp:1.30, picks:2, plus:2},
  {id:'intense', name:'专精', cost:6, xp:1.65, picks:1, plus:4}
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
  squad:  {name:'有用一员', brief:'第 40 分钟替补登场，踢约 50 分钟',
           start:false, subByFit:0,               subByRating:2, from:40, subAt:0},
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
        {line:'tech', txt:'你回撤接应，与队友打出二过一配合', need:{passing:.5,technique:.3,offball:.2}},
        {line:'tech', txt:'你简单转移球权，保持进攻流畅', need:{passing:.6,vision:.4}}
      ],
      dribble:[
        {line:'tech', txt:'你在边路持球推进，正面过掉防守球员', need:{technique:.45,pace:.35,composure:.2}},
        {line:'body', txt:'你用身体护住皮球，扛开防守球员转身', need:{strength:.5,technique:.3,composure:.2}}
      ],
      offball:[
        {line:'body', txt:'你突然加速前插，甩开了盯防的后卫', need:{pace:.5,offball:.3,jumping:.2}},
        {line:'mind', txt:'你在越位线边缘游走，后卫进退两难', need:{offball:.6,decisions:.2,composure:.2}},
        {line:'mind', txt:'你迟迟没有摆脱盯防，在前场近乎隐身', need:{offball:.6,pace:.2,composure:.2}, hidden:true}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'你接到队友的传球，稍作调整起脚远射', need:{finishing:.5,technique:.3,composure:.2}},
        {line:'mind', kind:'open', txt:'你反越位成功形成单刀', need:{finishing:.4,offball:.3,composure:.3}},
        {line:'body', kind:'header', txt:'角球机会，你抢到前点甩头攻门', need:{jumping:.4,strength:.3,offball:.3}}
      ],
      setpiece:[
        {line:'tech', kind:'penalty', txt:'球队获得点球，你站在十二码前', need:{setpiece:.45,composure:.45,finishing:.1}},
        {line:'tech', kind:'fk', txt:'你主罚禁区前沿的任意球，直接攻门', need:{setpiece:.5,technique:.3,composure:.2}}
      ],
      keypass:[
        {line:'tech', txt:'你在禁区前沿送出一脚穿透防线的直塞', need:{passing:.5,vision:.35,technique:.15}},
        {line:'mind', txt:'你在肋部分球后迅速前插，队友心领神会', need:{passing:.35,vision:.35,offball:.3}}
      ],
      duel:[
        {line:'body', txt:'你和对方中卫争抢落点，身体对抗激烈', need:{strength:.45,jumping:.35,composure:.2}}
      ]
    }
  },
  中场:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你在中后场简单串联，转移进攻方向', need:{passing:.6,decisions:.4}},
        {line:'tech', txt:'你护球转身，把球交给位置更好的队友', need:{passing:.5,strength:.3,composure:.2}}
      ],
      dribble:[
        {line:'tech', txt:'你中场持球推进，连续摆脱两名防守球员', need:{technique:.45,pace:.3,composure:.25}},
        {line:'tech', txt:'你试图带球推进，被对手抢先捅走球权', need:{technique:.45,decisions:.3,pace:.25}, fail:true}
      ],
      offball:[
        {line:'mind', txt:'你横向移动接应，为持球队友拉开出球线路', need:{offball:.45,vision:.3,decisions:.25}},
        {line:'body', txt:'你从中场一路插上，冲到禁区前沿接应', need:{stamina:.4,pace:.35,offball:.25}}
      ],
      defend:[
        {line:'body', txt:'你回追完成一次关键抢断', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'tech', txt:'你贴身逼抢，破坏对方的组织节奏', need:{technique:.4,strength:.3,decisions:.3}},
        {line:'mind', txt:'对方反击时你防守失位，进攻方获得良机', need:{decisions:.5,offball:.3,composure:.2}, fail:true}
      ]
    },
    big:{
      shot:[
        {line:'tech', kind:'open', txt:'你在禁区前沿突施冷箭', need:{finishing:.5,technique:.3,composure:.2}},
        {line:'tech', kind:'open', txt:'你后插上进入禁区，迎球推射', need:{finishing:.45,offball:.3,composure:.25}}
      ],
      setpiece:[
        {line:'tech', kind:'penalty', txt:'球队获得点球，你主动走上十二码', need:{setpiece:.5,composure:.4,decisions:.1}},
        {line:'tech', kind:'fk', txt:'你主罚前场任意球，把球精准吊入禁区', need:{setpiece:.5,passing:.3,vision:.2}}
      ],
      keypass:[
        {line:'tech', txt:'你在中场拿球，观察队友跑位后送出直塞', need:{passing:.55,vision:.3,decisions:.15}},
        {line:'mind', txt:'你外脚背送出贴地斩，撕开防线', need:{passing:.45,technique:.3,vision:.25}}
      ],
      duel:[
        {line:'body', txt:'你在中场与对手硬碰硬，争夺第二落点', need:{strength:.45,jumping:.3,decisions:.25}}
      ]
    }
  },
  后卫:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你顶住压迫，短传交给回撤的中场', need:{passing:.45,composure:.3,technique:.25}},
        {line:'tech', txt:'你简单横传控制节奏，稳住球权', need:{passing:.6,composure:.4}}
      ],
      defend:[
        {line:'body', txt:'对方边锋加速突破，你卡住身位进行一对一防守', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'body', txt:'对手快速反击，你回追破坏', need:{pace:.45,stamina:.3,decisions:.25}},
        {line:'tech', txt:'对方中场直塞，你及时铲断拦截', need:{technique:.4,decisions:.3,strength:.3}},
        {line:'mind', txt:'你防守失位，对方边锋轻松内切制造险情', need:{decisions:.5,offball:.3,composure:.2}, fail:true}
      ],
      offball:[
        {line:'mind', txt:'你造越位时机精准，让对手前锋无功而返', need:{decisions:.5,offball:.4,composure:.1}},
        {line:'body', txt:'你压上参与进攻，在边路提供了接应点', need:{stamina:.4,pace:.35,decisions:.25}}
      ]
    },
    big:{
      setpiece:[
        {line:'body', kind:'header', txt:'角球机会，你高高跃起头球攻门', need:{jumping:.55,strength:.3,composure:.15}},
        {line:'tech', kind:'penalty', txt:'球队获得点球，你作为第一点球手站上十二码', need:{setpiece:.4,composure:.4,jumping:.2}}
      ],
      tackle:[
        {line:'body', txt:'对手单刀杀入禁区，你飞身堵抢', need:{strength:.4,pace:.35,decisions:.25}},
        {line:'mind', txt:'对方高球吊入禁区，你抢到第一点解围', need:{jumping:.4,decisions:.3,strength:.3}}
      ],
      keypass:[
        {line:'tech', txt:'你从后场送出长传，直接找到前场队友', need:{passing:.5,technique:.3,vision:.2}}
      ],
      duel:[
        {line:'body', txt:'你和对方中锋贴身肉搏，争夺每一个落点', need:{strength:.5,jumping:.3,composure:.2}}
      ]
    }
  },
  门将:{
    ordinary:{
      pass:[
        {line:'tech', txt:'你稳稳接住回传，快速分边发动进攻', need:{kicking:.5,passing:.3,decisions:.2}},
        {line:'tech', txt:'你开出一记长传，直接找到前场队友', need:{kicking:.6,passing:.4}}
      ],
      claim:[
        {line:'body', txt:'对方传中，你在人群中稳稳将球摘下', need:{aerial:.45,strength:.3,handling:.25}},
        {line:'mind', txt:'你提前判断落点，出击把球没收', need:{positioning:.4,decisions:.35,aerial:.25}}
      ]
    },
    big:{
      save:[
        {line:'tech', txt:'对手禁区外突施冷箭，你飞身扑救', need:{reflexes:.45,positioning:.3,handling:.25}},
        {line:'tech', txt:'对方近距离头球攻门，你反应极快', need:{reflexes:.5,handling:.3,composure:.2}},
        {line:'body', txt:'对方前锋单刀杀入禁区，你出击封堵', need:{aerial:.4,decisions:.3,strength:.3}},
        {line:'mind', txt:'对手主罚点球，你判断方向飞身扑出', need:{reflexes:.35,positioning:.3,composure:.35}}
      ],
      command:[
        {line:'mind', txt:'对方角球攻势凶猛，你在禁区内指挥防线站位', need:{command:.45,positioning:.35,decisions:.2}}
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
  '你不断跑动寻找空间，队友在后场组织。',
  '比赛节奏很快，攻防转换一波接一波。',
  '教练在场边大声提醒你注意站位。',
  '球迷的助威声一浪高过一浪。',
  '对手收缩防线，你在前场耐心倒脚。',
  '你回撤到中场接应，帮助球队把球控住。',
  '场上的对抗越来越激烈，每一次拼抢都不留余地。'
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
